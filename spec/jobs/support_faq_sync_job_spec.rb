require 'rails_helper'

RSpec.describe SupportFaqSyncJob, type: :job do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:agent) { create(:user, account: account, role: :agent) }
  let(:auth) { { 'access-token' => 'temporary-token', 'client' => 'client', 'uid' => admin.email, 'token-type' => 'Bearer' } }

  it 'enqueues FAQ synchronization outside the web request' do
    expect do
      described_class.perform_later(account.id, admin.id, auth, 'guia-dracma')
    end.to have_enqueued_job(described_class).with(account.id, admin.id, auth, 'guia-dracma')
  end

  it 'runs FAQ synchronization for an administrator' do
    service = instance_double(Support::FaqSyncService, perform: true)
    allow(Support::FaqSyncService).to receive(:new).and_return(service)

    described_class.perform_now(account.id, admin.id, auth, 'guia-dracma')

    expect(Support::FaqSyncService).to have_received(:new).with(account, auth, 'guia-dracma')
  end

  it 'rejects an auth session belonging to another user' do
    allow(Support::FaqSyncService).to receive(:new)

    expect do
      described_class.perform_now(account.id, admin.id, auth.merge('uid' => 'other@example.com'))
    end.to raise_error(Pundit::NotAuthorizedError)
    expect(Support::FaqSyncService).not_to have_received(:new)
  end

  it 'rejects a non-administrator without calling the support agent' do
    allow(Support::FaqSyncService).to receive(:new)

    expect do
      described_class.perform_now(account.id, agent.id, auth)
    end.to raise_error(Pundit::NotAuthorizedError)
    expect(Support::FaqSyncService).not_to have_received(:new)
  end
end
