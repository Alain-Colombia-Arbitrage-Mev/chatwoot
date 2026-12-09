require 'rails_helper'

RSpec.describe Support::FaqSyncService do
  let(:account) { create(:account) }
  let(:auth) { { 'access-token' => 'temporary-token', 'client' => 'client', 'uid' => 'admin@example.com', 'token-type' => 'Bearer' } }
  let(:response) { instance_double(HTTParty::Response, code: 200, parsed_response: { 'indexed' => 3 }) }

  around do |example|
    with_modified_env(
      SUPPORT_AGENT_INTERNAL_URL: 'http://mindbliss-support-agent:9108',
      SUPPORT_MAINTENANCE_TOKEN: 'maintenance-token'
    ) { example.run }
  end

  it 'forwards the administrator auth only to the support agent' do
    allow(HTTParty).to receive(:post).and_return(response)

    expect(described_class.new(account, auth, 'guia-dracma').perform).to eq(response)
    expect(HTTParty).to have_received(:post) do |url, options|
      expect(url).to eq('http://mindbliss-support-agent:9108/maintenance/faq/sync')
      expect(options[:headers]['Authorization']).to eq('Bearer maintenance-token')
      expect(JSON.parse(options[:body])).to include(
        'account_id' => account.id,
        'portal_slug' => 'guia-dracma',
        'chatwoot_auth' => auth
      )
    end
  end
end
