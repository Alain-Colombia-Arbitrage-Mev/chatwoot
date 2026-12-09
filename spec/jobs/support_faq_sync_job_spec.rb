require 'rails_helper'

RSpec.describe SupportFaqSyncJob, type: :job do
  let(:account) { create(:account) }
  let(:admin) { create(:user, account: account, role: :administrator) }
  let(:agent) { create(:user, account: account, role: :agent) }

  it 'enqueues FAQ synchronization without authentication secrets' do
    expect do
      described_class.perform_later(account.id, admin.id, 'guia-dracma')
    end.to have_enqueued_job(described_class).with(account.id, admin.id, 'guia-dracma')
  end

  it 'runs FAQ synchronization for an administrator' do
    service = instance_double(Support::FaqSyncService, perform: true)
    allow(Support::FaqSyncService).to receive(:new).and_return(service)

    described_class.perform_now(account.id, admin.id, 'guia-dracma')

    expect(Support::FaqSyncService).to have_received(:new).with(account, admin, 'guia-dracma')
  end

  it 'rejects a non-administrator without calling the support agent' do
    allow(Support::FaqSyncService).to receive(:new)

    expect do
      described_class.perform_now(account.id, agent.id)
    end.to raise_error(Pundit::NotAuthorizedError)
    expect(Support::FaqSyncService).not_to have_received(:new)
  end
end
