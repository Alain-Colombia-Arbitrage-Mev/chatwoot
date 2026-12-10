# Creates a CRM ticket conversation immediately after the first outbound email
# sent by a human agent from an email inbox. The original email conversation stays
# intact; the ticket is registered in the account's API ticket inbox so it appears
# in Conversations and the Support CRM board.
class Support::EmailTicketService
  TICKET_LABELS = %w[dracma_ticket dracma_ticket_email dracma_ticket_created].freeze
  TICKET_INBOX_NAME = 'Dracma · CRM tickets'.freeze

  def initialize(message:)
    @message = message
    @conversation = message.conversation
    @account = message.account
    @sender = message.sender
  end

  def perform
    return unless eligible?
    return if @conversation.custom_attributes['support_crm_ticket_id'].present?

    inbox = ticket_inbox
    return if inbox.blank? || inbox.id == @conversation.inbox_id

    contact_inbox = ContactInboxBuilder.new(contact: @conversation.contact, inbox: inbox).perform
    return if contact_inbox.blank?

    ticket = nil
    ActiveRecord::Base.transaction do
      ticket = create_ticket(inbox, contact_inbox)
      add_ticket_note(ticket)
      ticket.update_labels(TICKET_LABELS)
      link_source(ticket)
    end
    Rails.logger.info("[support] email ticket ##{ticket.display_id} created from conversation #{@conversation.display_id}")
    ticket
  rescue StandardError => e
    Rails.logger.error("[support] email ticket creation failed for message #{@message.id}: #{e.class}: #{e.message}")
    nil
  end

  private

  def eligible?
    @conversation.inbox.email? &&
      @sender.is_a?(User) &&
      @message.outgoing? &&
      @conversation.messages.where.not(message_type: :activity).where.not(id: @message.id).none?
  end

  def ticket_inbox
    configured_id = ENV['SUPPORT_TICKET_INBOX_ID'].to_i
    return @account.inboxes.find_by(id: configured_id) if configured_id.positive?

    @account.inboxes.find_by(name: TICKET_INBOX_NAME) ||
      @account.inboxes.where(channel_type: 'Channel::Api').detect { |inbox| inbox.name.to_s.match?(/ticket|crm/i) }
  end

  def create_ticket(inbox, contact_inbox)
    Conversation.create!(
      account_id: @account.id,
      inbox_id: inbox.id,
      contact_id: @conversation.contact_id,
      contact_inbox_id: contact_inbox.id,
      status: 'open',
      assignee_id: @sender.id,
      additional_attributes: { mail_subject: ticket_subject },
      custom_attributes: {
        'support_ticket_origin' => 'outbound_email',
        'support_ticket_status' => 'open',
        'support_source_conversation_id' => @conversation.id,
        'support_source_display_id' => @conversation.display_id,
        'support_ticket_created_at' => Time.current.iso8601,
        'support_ticket_created_by_id' => @sender.id,
        'support_ticket_created_by_name' => @sender.available_name
      }
    )
  end

  def add_ticket_note(ticket)
    content = [
      '**Ticket creado desde correo saliente**',
      "Enviado por: #{@sender.available_name}",
      "Asunto: #{ticket_subject}",
      '',
      @message.content.to_s
    ].join("\n").truncate(8000)

    params = ActionController::Parameters.new(
      content: content,
      private: true,
      message_type: 'outgoing'
    )
    Messages::MessageBuilder.new(@sender, ticket, params).perform
  end

  def link_source(ticket)
    @conversation.update!(
      custom_attributes: @conversation.custom_attributes.merge(
        'support_crm_ticket_id' => ticket.id,
        'support_crm_ticket_display_id' => ticket.display_id,
        'support_crm_ticket_inbox_id' => ticket.inbox_id,
        'support_crm_ticket_created_at' => Time.current.iso8601
      )
    )
  end

  def ticket_subject
    subject = @conversation.additional_attributes['mail_subject'].presence ||
              @conversation.messages.where(message_type: :incoming).last&.content.presence ||
              @message.content
    "Correo: #{subject.to_s.squish.truncate(160)}"
  end
end
