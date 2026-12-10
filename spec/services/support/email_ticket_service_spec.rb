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

  let(:message) do
    create(:message,
           account: account,
           conversation: conversation,
           inbox: email_inbox,
           sender: agent,
           message_type: 'outgoing',
           content: 'Respuesta enviada desde la bandeja')
  end

  it 'creates one linked CRM ticket after the first outbound email' do
    service = described_class.new(message: message)

    expect { service.perform }.to change { account.conversations.count }.by(1)

    ticket = account.conversations.find_by(inbox: ticket_inbox)
    expect(ticket).to be_present
    expect(ticket.status).to eq('open')
    expect(ticket.assignee).to eq(agent)
    expect(ticket.additional_attributes['mail_subject']).to include('Solicitud de soporte')
    expect(ticket.labels.map(&:name)).to include('dracma_ticket', 'dracma_ticket_email', 'dracma_ticket_outbound')
    expect(ticket.messages.find_by(private: true)).to be_present
    expect(ticket.custom_attributes['support_source_conversation_id']).to eq(conversation.id)

    expect(conversation.reload.custom_attributes['support_crm_ticket_id']).to eq(ticket.id)
    expect(conversation.custom_attributes['support_crm_ticket_display_id']).to eq(ticket.display_id)

    expect { service.perform }.not_to change { account.conversations.count }
  end

  it 'creates one linked CRM ticket after the first inbound email to support' do
    email_channel.update!(email: 'soporte@dracma.club')
    incoming = create(:message,
                      account: account,
                      conversation: conversation,
                      inbox: email_inbox,
                      sender: contact,
                      message_type: 'incoming',
                      content: 'Necesito ayuda con mi cuenta')

    service = described_class.new(message: incoming)

    expect { service.perform }.to change { account.conversations.count }.by(1)

    ticket = account.conversations.find_by(inbox: ticket_inbox)
    expect(ticket).to be_present
    expect(ticket.assignee).to eq(agent)
    expect(ticket.labels.map(&:name)).to include('dracma_ticket_inbound')
    expect(ticket.custom_attributes['support_ticket_origin']).to eq('inbound_email')
    expect(ticket.custom_attributes['support_ticket_contact_email']).to eq(contact.email)
    expect(ticket.messages.find_by(private: true)).to be_present
    expect(conversation.reload.custom_attributes['support_crm_ticket_id']).to eq(ticket.id)
  end

  it 'does not create a ticket for a reply in an existing email thread' do
    create(:message, account: account, conversation: conversation, inbox: email_inbox,
                     sender: contact, message_type: 'incoming', content: 'Mensaje original')
    service = described_class.new(message: message)

    expect { service.perform }.not_to change { account.conversations.count }
  end
end
