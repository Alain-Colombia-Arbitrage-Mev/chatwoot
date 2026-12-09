require 'rails_helper'

RSpec.describe Support::HelpCenter::Importer do
  let(:account) { create(:account) }
  let(:author) { create(:user, account: account) }
  let(:portal) do
    create(
      :portal,
      account: account,
      slug: 'user-guide',
      config: {
        allowed_locales: %w[es en],
        default_locale: 'es',
        draft_locales: []
      }
    )
  end
  let(:data) do
    JSON.parse(Rails.root.join('lib/support/help_center/dracma.json').read)
  end

  before do
    create(:article, portal: portal, account: account, author: author, locale: 'es')
  end

  it 'publishes every Spanish and English Dracma article without creating duplicates' do
    2.times { described_class.new(portal: portal, data: data).perform }

    expect(portal.categories.count).to eq(6)
    expect(portal.articles.published.where(locale: 'es').count).to eq(13)
    expect(portal.articles.published.where(locale: 'en').count).to eq(13)
    expect(portal.articles.where(locale: 'en').where.not(associated_article_id: nil).count).to eq(13)
    expect(portal.articles.where(locale: 'en').pluck(:slug)).to include('card-limits-en')
    expect(portal.articles.where(locale: 'es').pluck(:status).uniq).to eq(['published'])
    expect(portal.reload.allowed_locale_codes).to contain_exactly('es', 'en')
    expect(portal.draft_locale_codes).to be_empty
  end
end
