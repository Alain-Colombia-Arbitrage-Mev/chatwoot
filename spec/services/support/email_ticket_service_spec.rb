require 'rails_helper'

RSpec.describe Support::EmailTicketService do
  let(:account) { create(:account) }
  let(:agent) { create(:user, account: account, role: 'agent') }
  let(:contact) { create(:contact, :with_email, account: account) }
  let(:email_channel) { create(:channel_email, account: account) }
  let(:email_inbox) { email_channel.inbox }
  let(:ticket_channel) { create(:channel_api, account: account) }
  let(:ticket_inbox) { ticket_channel.inbox.tap { |inbox| inbox.update!(name: 'Dracma · CRM tickets') } }
  let(:contact_inbox) { create(:contact_inbox, contact: contact, inbox: email_inbox) }
  let(:conversation) do
    create(:conversation,
           account: account,
           inbox: email_inbox,
           contact: contact,
           contact_inbox: contact_inbox,
           additional_attributes: { 'mail_subject' => 'Solicitud de soporte' })
  end

  before { ticket_inbox }

  def build_message(direction:, content:, sender:)
    create(:message,
           account: account,
           conversation: conversation,
           inbox: email_inbox,
           sender: sender,
           message_type: direction,
           content: content)
  end

  def tracking_code_for(message)
    "DRC-#{conversation.display_id}-#{message.id}"
  end

  it 'creates one linked ticket and a tracking code for the first outbound email' do
    message = build_message(direction: 'outgoing', content: 'Respuesta enviada desde la bandeja', sender: agent)

    expect { described_class.new(message: message).perform }.to change { account.conversations.count }.by(1)

    ticket = account.conversations.find_by(inbox: ticket_inbox)
    expect(ticket).to be_present
    expect(ticket.status).to eq('open')
    expect(ticket.assignee).to eq(agent)
    expect(ticket.additional_attributes['mail_subject']).to include('Solicitud de soporte')
    expect(ticket.labels.map(&:name)).to include(
      'dracma_ticket', 'dracma_ticket_email', 'dracma_ticket_created', 'dracma_ticket_outbound'
    )
    expect(ticket.custom_attributes['support_ticket_email_count']).to eq(1)
    expect(ticket.custom_attributes['support_ticket_last_tracking_code']).to eq(tracking_code_for(message))
    expect(ticket.custom_attributes['support_ticket_tracking_codes']).to include(tracking_code_for(message))
    expect(ticket.messages.find_by(private: true)).to be_present

    expect(conversation.reload.custom_attributes['support_crm_ticket_id']).to eq(ticket.id)
    expect(conversation.custom_attributes['support_ticket_last_tracking_code']).to eq(tracking_code_for(message))
    expect(message.reload.content_attributes['support_ticket']).to include(
      'id' => ticket.id,
      'tracking_code' => tracking_code_for(message),
      'direction' => 'outbound'
    )
  end

  it 'creates one linked ticket after the first inbound email to support' do
    email_channel.update!(email: 'soporte@dracma.club')
    message = build_message(direction: 'incoming', content: 'Necesito ayuda con mi cuenta', sender: contact)

    expect { described_class.new(message: message).perform }.to change { account.conversations.count }.by(1)

    ticket = account.conversations.find_by(inbox: ticket_inbox)
    expect(ticket).to be_present
    expect(ticket.assignee).to eq(agent)
    expect(ticket.labels.map(&:name)).to include('dracma_ticket_inbound')
    expect(ticket.custom_attributes['support_ticket_origin']).to eq('inbound_email')
    expect(ticket.custom_attributes['support_ticket_contact_email']).to eq(contact.email)
    expect(ticket.messages.find_by(private: true)).to be_present
    expect(message.reload.content_attributes['support_ticket']).to include(
      'tracking_code' => tracking_code_for(message),
      'direction' => 'inbound'
    )
  end

  it 'links later emails to the same ticket with a unique tracking code' do
    first = build_message(direction: 'outgoing', content: 'Primer correo', sender: agent)
    described_class.new(message: first).perform
    ticket = account.conversations.find_by(inbox: ticket_inbox)

    reply = build_message(direction: 'incoming', content: 'Respuesta del cliente', sender: contact)
    expect { described_class.new(message: reply).perform }.not_to change { account.conversations.count }

    expect(reply.reload.content_attributes['support_ticket']).to include(
      'id' => ticket.id,
      'tracking_code' => tracking_code_for(reply),
      'direction' => 'inbound'
    )
    expect(ticket.reload.custom_attributes['support_ticket_email_count']).to eq(2)
    expect(ticket.custom_attributes['support_ticket_last_tracking_code']).to eq(tracking_code_for(reply))
    expect(ticket.custom_attributes['support_ticket_tracking_codes']).to include(
      tracking_code_for(first), tracking_code_for(reply)
    )
    expect(ticket.messages.where(private: true).count).to be >= 2
  end

  it 'is idempotent for the same email message' do
    message = build_message(direction: 'outgoing', content: 'Correo único', sender: agent)
    service = described_class.new(message: message)
    service.perform
    ticket = account.conversations.find_by(inbox: ticket_inbox)

    expect { service.perform }.not_to change { ticket.messages.where(private: true).count }
    expect(ticket.reload.custom_attributes['support_ticket_email_count']).to eq(1)
  end
end
