class Support::HelpCenter::Importer
  def initialize(portal:, data:)
    @portal = portal
    @data = data.deep_stringify_keys
  end

  def perform
    ActiveRecord::Base.transaction do
      categories = import_categories
      articles = import_articles(categories)
      update_portal(articles)
    end
  end

  private

  attr_reader :portal, :data

  def import_categories
    data.fetch('categories').each_with_object({}) do |entry, result|
      root_slug = entry.fetch('root_slug')
      locale = entry.fetch('locale')
      category = portal.categories.find_or_initialize_by(slug: entry.fetch('slug'), locale: locale)
      category.account_id = portal.account_id
      category.parent_category_id = nil
      category.associated_category_id = locale == portal.default_locale ? nil : result.fetch(root_slug).id
      category.name = entry.fetch('name')
      category.description = entry['description']
      category.position = entry['position']
      category.icon = entry['icon'].presence
      category.save!
      result[root_slug] ||= category if locale == portal.default_locale
      result["#{root_slug}:#{locale}"] = category
    end
  end

  def import_articles(categories)
    root_author = portal.articles.order(:id).first&.author || portal.account.users.first
    raise 'A portal author is required to import articles' if root_author.blank?

    data.fetch('articles').each_with_object({}) do |entry, result|
      root_slug = entry.fetch('root_slug')
      locale = entry.fetch('locale')
      root_article = result.fetch(root_slug) if locale != portal.default_locale
      article = portal.articles.find_or_initialize_by(slug: entry.fetch('slug'))
      article.account_id = portal.account_id
      author = User.find_by(email: entry['author_email']) if entry['author_email'].present?
      article.author_id = author&.id || result[root_slug]&.author_id || root_author.id
      article.associated_article_id = locale == portal.default_locale ? article.associated_article_id : root_article.id
      article.category_id = categories.fetch("#{entry.dig('category', 'slug')}:#{entry.dig('category', 'locale')}").id
      article.locale = locale
      article.title = entry.fetch('title')
      article.description = entry['description']
      article.content = entry.fetch('content')
      article.status = entry.fetch('status')
      article.position = entry['position']
      article.meta = entry['meta'] || {}
      article.save!
      result[root_slug] ||= article if locale == portal.default_locale
      result["#{root_slug}:#{locale}"] = article
    end
  end

  def update_portal(articles)
    popular_content = begin
      portal.config.fetch('popular_content', {})
    rescue NoMethodError
      {}
    end

    data.dig('portal', 'popular_article_slugs')&.each do |locale, slugs|
      popular_content[locale] = {
        'article_ids' => slugs.map { |slug| articles.fetch(slug).id },
        'category_ids' => popular_content.dig(locale, 'category_ids') || []
      }
    end

    portal.update!(
      name: data.dig('portal', 'name').presence || portal.name,
      default_locale: data.dig('portal', 'default_locale').presence || portal.default_locale,
      config: portal.config.merge(
        'allowed_locales' => data.dig('portal', 'allowed_locales') || portal.allowed_locale_codes,
        'draft_locales' => data.dig('portal', 'draft_locales') || portal.draft_locale_codes,
        'popular_content' => popular_content
      )
    )
  end
end
