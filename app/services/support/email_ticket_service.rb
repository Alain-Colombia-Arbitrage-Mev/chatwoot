# Links every inbound or outbound email to a CRM ticket and gives each email a
# unique tracking code. The first email creates the ticket; later emails in the
# same thread add tracking notes to that ticket instead of duplicating it. The
# original email conversation stays intact and is linked to the ticket.
class Support::EmailTicketService
  TICKET_LABELS = %w[dracma_ticket dracma_ticket_email dracma_ticket_created].freeze
  TICKET_INBOX_NAME = 'Dracma · CRM tickets'.freeze
  SUPPORT_EMAIL_INBOX = 'soporte@dracma.club'.freeze
  MAX_TRACKING_CODES = 50

  def initialize(message:)
    @message = message
    @conversation = message.conversation
    @account = message.account
    @sender = message.sender
    @tracking_code = tracking_code
    @author = ticket_author
  end

  def perform
    return unless eligible?
    return if already_tracked?
    return unless @author

    inbox = ticket_inbox
    return if inbox.blank? || inbox.id == @conversation.inbox_id

    ticket = existing_ticket
    ticket ||= create_ticket(inbox)
    return if ticket.blank?

    ActiveRecord::Base.transaction do
      add_ticket_note(ticket)
      update_message_tracking(ticket)
      update_ticket_tracking(ticket)
      link_source(ticket)
    end
    Rails.logger.info("[support] email #{@tracking_code} linked to ticket ##{ticket.display_id}")
    ticket
  rescue StandardError => e
    Rails.logger.error("[support] email ticket tracking failed for message #{@message.id}: #{e.class}: #{e.message}")
    nil
  end

  private

  def inbound?
    @message.incoming?
  end

  def eligible?
    @conversation.inbox.email? &&
      !@conversation.additional_attributes['auto_reply'] &&
      (inbound? ? support_email_inbox? : @sender.is_a?(User))
  end

  def support_email_inbox?
    email = @conversation.inbox.channel.try(:email)
    email.to_s.casecmp?(ENV.fetch('SUPPORT_EMAIL_INBOX', SUPPORT_EMAIL_INBOX))
  end

  def already_tracked?
    (@message.content_attributes || {}).dig('support_ticket', 'tracking_code') == @tracking_code
  end

  def tracking_code
    "DRC-#{@conversation.display_id || @conversation.id}-#{@message.id}"
  end

  def ticket_author
    return @sender if @sender.is_a?(User)

    @account.users.find_by(email: ENV.fetch('SUPPORT_TICKET_ASSIGNEE_EMAIL', 'soportedespierta01@gmail.com')) ||
      @account.users.order(:id).first
  end

  def ticket_inbox
    configured_id = ENV['SUPPORT_TICKET_INBOX_ID'].to_i
    return @account.inboxes.find_by(id: configured_id) if configured_id.positive?

    @account.inboxes.find_by(name: TICKET_INBOX_NAME) ||
      @account.inboxes.where(channel_type: 'Channel::Api').detect { |inbox| inbox.name.to_s.match?(/ticket|crm/i) }
  end

  def existing_ticket
    id = @conversation.custom_attributes['support_crm_ticket_id'].to_i
    return if id <= 0

    @account.conversations.find_by(id: id)
  end

  def create_ticket(inbox)
    contact_inbox = ContactInboxBuilder.new(contact: @conversation.contact, inbox: inbox).perform
    return if contact_inbox.blank?

    ticket = Conversation.create!(
      account_id: @account.id,
      inbox_id: inbox.id,
      contact_id: @conversation.contact_id,
      contact_inbox_id: contact_inbox.id,
      status: 'open',
      assignee_id: @author.id,
      additional_attributes: { mail_subject: ticket_subject },
      custom_attributes: initial_ticket_attributes
    )
    ticket.update_labels(ticket_labels)
    ticket
  end

  def initial_ticket_attributes
    attributes = {
      'support_ticket_origin' => inbound? ? 'inbound_email' : 'outbound_email',
      'support_ticket_status' => 'open',
      'support_source_conversation_id' => @conversation.id,
      'support_source_display_id' => @conversation.display_id,
      'support_ticket_created_at' => Time.current.iso8601,
      'support_ticket_created_by_id' => @author.id,
      'support_ticket_created_by_name' => @author.available_name,
      'support_ticket_tracking_code' => @tracking_code,
      'support_ticket_tracking_codes' => [@tracking_code],
      'support_ticket_email_count' => 1,
      'support_ticket_last_tracking_code' => @tracking_code,
      'support_ticket_last_email_at' => Time.current.iso8601,
      'support_ticket_last_direction' => email_direction
    }

    if inbound?
      attributes.merge(
        'support_ticket_contact_id' => @conversation.contact_id,
        'support_ticket_contact_name' => @conversation.contact.name.to_s,
        'support_ticket_contact_email' => @conversation.contact.email.to_s
      )
    else
      attributes.merge('support_ticket_sent_by_id' => @sender.id, 'support_ticket_sent_by_name' => @sender.available_name)
    end
  end

  def ticket_labels
    TICKET_LABELS + [inbound? ? 'dracma_ticket_inbound' : 'dracma_ticket_outbound']
  end

  def add_ticket_note(ticket)
    heading = inbound? ? '**Correo recibido vinculado al ticket**' : '**Correo enviado vinculado al ticket**'
    who = if inbound?
            "De: #{@conversation.contact.name} <#{@conversation.contact.email}>"
          else
            "Enviado por: #{@sender.available_name}"
          end

    content = [
      heading,
      "Código de rastreo: #{@tracking_code}",
      who,
      "Asunto: #{ticket_subject}",
      '',
      @message.content.to_s
    ].join("\n").truncate(8000)

    params = ActionController::Parameters.new(
      content: content,
      private: true,
      message_type: 'outgoing'
    )
    Messages::MessageBuilder.new(@author, ticket, params).perform
  end

  def update_message_tracking(ticket)
    tracking = (@message.content_attributes['support_ticket'] || {}).merge(
      'id' => ticket.id,
      'display_id' => ticket.display_id,
      'tracking_code' => @tracking_code,
      'direction' => email_direction,
      'email_message_id' => (@message.source_id.presence || @message.id.to_s)
    )
    @message.update!(content_attributes: @message.content_attributes.merge('support_ticket' => tracking))
  end

  def update_ticket_tracking(ticket)
    attributes = ticket.custom_attributes || {}
    codes = Array(attributes['support_ticket_tracking_codes']).last(MAX_TRACKING_CODES - 1) + [@tracking_code]
    count = attributes['support_ticket_email_count'].to_i + (@tracking_code == attributes['support_ticket_tracking_code'] ? 0 : 1)
    ticket.update!(
      custom_attributes: attributes.merge(
        'support_ticket_tracking_codes' => codes.uniq,
        'support_ticket_email_count' => count,
        'support_ticket_last_tracking_code' => @tracking_code,
        'support_ticket_last_email_at' => Time.current.iso8601,
        'support_ticket_last_direction' => email_direction,
        'support_ticket_contact_email' => @conversation.contact.email.to_s,
        'support_ticket_contact_name' => @conversation.contact.name.to_s
      )
    )
  end

  def link_source(ticket)
    @conversation.update!(
      custom_attributes: @conversation.custom_attributes.merge(
        'support_crm_ticket_id' => ticket.id,
        'support_crm_ticket_display_id' => ticket.display_id,
        'support_crm_ticket_inbox_id' => ticket.inbox_id,
        'support_crm_ticket_created_at' => @conversation.custom_attributes['support_crm_ticket_created_at'] || Time.current.iso8601,
        'support_ticket_tracking_code' => ticket.custom_attributes['support_ticket_tracking_code'],
        'support_ticket_last_tracking_code' => @tracking_code,
        'support_ticket_email_count' => ticket.custom_attributes['support_ticket_email_count']
      )
    )
  end

  def email_direction
    inbound? ? 'inbound' : 'outbound'
  end

  def ticket_subject
    subject = @conversation.additional_attributes['mail_subject'].presence ||
              @conversation.messages.where(message_type: :incoming).last&.content.presence ||
              @message.content
    "Correo: #{subject.to_s.squish.truncate(160)}"
  end
end
