require 'rails_helper'

RSpec.describe Support::FaqSyncService do
  let(:account) { create(:account) }
  let(:actor) { create(:user, account: account, role: :administrator) }
  let(:response) { instance_double(HTTParty::Response, code: 200, parsed_response: { 'indexed' => 3 }) }

  around do |example|
    with_modified_env(
      SUPPORT_AGENT_INTERNAL_URL: 'http://mindbliss-support-agent:9108',
      SUPPORT_MAINTENANCE_TOKEN: 'maintenance-token'
    ) { example.run }
  end

  it 'forwards a temporary admin API token when the user does not already have one' do
    allow(HTTParty).to receive(:post).and_return(response)
    actor.access_token&.destroy

    described_class.new(account, actor, 'guia-dracma').perform

    expect(HTTParty).to have_received(:post) do |url, options|
      expect(url).to eq('http://mindbliss-support-agent:9108/maintenance/faq/sync')
      expect(options[:headers]['Authorization']).to eq('Bearer maintenance-token')
      expect(JSON.parse(options[:body])).to include(
        'account_id' => account.id,
        'portal_slug' => 'guia-dracma'
      )
    end
    expect(actor.reload.access_token).to be_nil
  end

  it 'preserves a persistent admin API token' do
    allow(HTTParty).to receive(:post).and_return(response)
    token = actor.access_token

    described_class.new(account, actor).perform

    expect(token.reload).to be_present
  end
end
