require 'rails_helper'

RSpec.describe SupportMaintenanceJob, type: :job do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:agent) { create(:user, account: account, role: :agent) }

  it 'rejects a non-administrator without dispatching maintenance' do
    allow(Support::FaqSyncService).to receive(:new)

    expect do
      described_class.perform_now(account.id, agent.id, 'faq_sync')
    end.to raise_error(Pundit::NotAuthorizedError)
    expect(Support::FaqSyncService).not_to have_received(:new)
  end

  it 'runs FAQ synchronization for an administrator' do
    access_token = instance_double(AccessToken, token: 'temporary-token', destroy: true)
    allow(AccessToken).to receive(:where).and_return(instance_double(ActiveRecord::Relation, first_or_create!: [access_token, false]))
    service = instance_double(Support::FaqSyncService, perform: true)
    allow(Support::FaqSyncService).to receive(:new).and_return(service)

    described_class.perform_now(account.id, admin.id, 'faq_sync', nil, 'guia-dracma')

    expect(Support::FaqSyncService).to have_received(:new).with(account, admin, 'guia-dracma', access_token)
  end

  it 'rejects unsupported maintenance actions' do
    expect do
      described_class.perform_now(account.id, admin.id, 'unknown')
    end.to raise_error(ArgumentError, /unsupported maintenance action/)
  end
end
