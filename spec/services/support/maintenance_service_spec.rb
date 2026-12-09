require 'rails_helper'

RSpec.describe Support::MaintenanceService do
  let(:account) { create(:account) }
  let(:access_token) { instance_double(AccessToken, token: 'temporary-token') }
  let(:response) { instance_double(HTTParty::Response, code: 200, parsed_response: { 'deleted' => true }) }

  around do |example|
    with_modified_env(
      SUPPORT_AGENT_INTERNAL_URL: 'http://mindbliss-support-agent:9108',
      SUPPORT_MAINTENANCE_TOKEN: 'maintenance-token'
    ) { example.run }
  end

  it 'forwards the typed confirmation and temporary API identity' do
    allow(HTTParty).to receive(:post).and_return(response)

    described_class.new(account, 'conversations_purge', 'BORRAR CONVERSACIONES 3', access_token).perform

    expect(HTTParty).to have_received(:post) do |url, options|
      expect(url).to eq('http://mindbliss-support-agent:9108/maintenance/conversations/purge')
      expect(options[:headers]['Authorization']).to eq('Bearer maintenance-token')
      expect(JSON.parse(options[:body])).to eq(
        'account_id' => account.id,
        'confirm' => 'BORRAR CONVERSACIONES 3',
        'chatwoot_api_token' => 'temporary-token'
      )
    end
  end
end
