namespace :support do
  namespace :help_center do
    desc 'Import or update the versioned Dracma Help Center content'
    task import: :environment do
      portal = Portal.find_by!(slug: ENV.fetch('HELP_CENTER_SLUG', 'user-guide'))
      data = JSON.parse(Rails.root.join('lib/support/help_center/dracma.json').read)
      Support::HelpCenter::Importer.new(portal: portal, data: data).perform
      puts JSON.generate(
        portal: portal.slug,
        categories: portal.categories.count,
        published_articles: portal.articles.published.count,
        locales: portal.articles.published.distinct.pluck(:locale).sort
      )
    end
  end
end
