require 'rails_helper'

RSpec.describe 'Api::V1::Accounts::SupportMaintenance', type: :request do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:response_body) { { articles: 4, indexed: 4, removed: 1 }.to_json }
  let(:agent_response) do
    instance_double(
      HTTParty::Response,
      code: 200,
      parsed_response: JSON.parse(response_body)
    )
  end

  before do
    allow(HTTParty).to receive(:post).and_return(agent_response)
  end

  around do |example|
    with_modified_env(
      SUPPORT_AGENT_INTERNAL_URL: 'http://mindbliss-support-agent:9108',
      SUPPORT_MAINTENANCE_TOKEN: 'maintenance-token'
    ) { example.run }
  end

  it 'routes maintenance actions to the singular support maintenance controller' do
    {
      faq_sync: 'faq_sync',
      memory_purge: 'memory_purge',
      conversations_purge: 'conversations_purge'
    }.each do |path, action|
      expect(post: "/api/v1/accounts/#{account.id}/support_maintenance/#{path}").to route_to(
        controller: 'api/v1/accounts/support_maintenance',
        action: action,
        account_id: account.id.to_s,
        format: 'json'
      )
    end
  end

  describe 'POST /api/v1/accounts/{account.id}/support_maintenance/faq_sync' do
    it 'rejects an agent from forwarding maintenance operations' do
      post "/api/v1/accounts/#{account.id}/support_maintenance/faq_sync",
           headers: agent.create_new_auth_token,
           as: :json

      expect(response).to have_http_status(:forbidden)
      expect(HTTParty).not_to have_received(:post)
    end

    it 'queues an administrator FAQ sync instead of blocking the request' do
      expect do
        post "/api/v1/accounts/#{account.id}/support_maintenance/faq_sync",
             params: { portal_slug: 'guia-dracma' },
             headers: admin.create_new_auth_token,
             as: :json
      end.to have_enqueued_job(SupportMaintenanceJob).with(account.id, admin.id, 'faq_sync', nil, 'guia-dracma')

      expect(response).to have_http_status(:accepted)
      expect(response.parsed_body).to include(
        'status' => 'queued',
        'account_id' => account.id
      )
      expect(HTTParty).not_to have_received(:post)
    end
  end

  describe 'POST /api/v1/accounts/{account.id}/support_maintenance/conversations_purge' do
    it 'rejects an incorrect confirmation before enqueueing deletion' do
      expect do
        post "/api/v1/accounts/#{account.id}/support_maintenance/conversations_purge",
             params: { confirm: 'BORRAR' },
             headers: admin.create_new_auth_token,
             as: :json
      end.not_to have_enqueued_job(SupportMaintenanceJob)

      expect(response).to have_http_status(:unprocessable_entity)
      expect(response.parsed_body).to eq('error' => 'confirmation_mismatch')
    end

    it 'forwards the exact typed confirmation and never accepts an account override' do
      post "/api/v1/accounts/#{account.id}/support_maintenance/conversations_purge",
           params: {
             confirm: "BORRAR CONVERSACIONES #{account.id}",
             account_id: account.id + 1
           },
           headers: admin.create_new_auth_token,
           as: :json

      expect(response).to have_http_status(:accepted)
      expect(response.parsed_body).to include(
        'status' => 'queued',
        'action' => 'conversations_purge'
      )
      expect(HTTParty).not_to have_received(:post)
    end
  end
end
