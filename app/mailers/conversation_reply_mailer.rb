class ConversationReplyMailer < ApplicationMailer
  # We needs to expose large attachments to the view as links
  # Small attachments are linked as mail attachments directly
  attr_reader :large_attachments

  include ConversationReplyMailerHelper
  include ReferencesHeaderBuilder
  include EmailAddressParseable
  default from: ENV.fetch('MAILER_SENDER_EMAIL', 'Chatwoot <accounts@chatwoot.com>')
  layout :choose_layout

  def reply_with_summary(conversation, last_queued_id)
    return unless smtp_config_set_or_development?

    init_conversation_attributes(conversation)
    return if conversation_already_viewed?

    recap_messages = @conversation.messages.chat.where('id < ?', last_queued_id).last(10)
    new_messages = @conversation.messages.chat.where('id >= ?', last_queued_id)
    @messages = recap_messages + new_messages
    @messages = @messages.select(&:email_reply_summarizable?)
    prepare_mail(true)
  end

  def reply_without_summary(conversation, last_queued_id)
    return unless smtp_config_set_or_development?

    init_conversation_attributes(conversation)
    return if conversation_already_viewed?

    @messages = @conversation.messages.chat.where(message_type: [:outgoing, :template]).where('id >= ?', last_queued_id)
    @messages = @messages.reject { |m| m.template? && !m.input_csat? }
    return false if @messages.count.zero?

    prepare_mail(false)
  end

  def email_reply(message)
    init_conversation_attributes(message.conversation)
    return unless smtp_config_set_or_development? || email_smtp_enabled? || (email_imap_enabled? && email_oauth_enabled?)

    @message = message
    prepare_mail(true)
  end

  def conversation_transcript(conversation, to_email)
    init_conversation_attributes(conversation)
    delivery_options = @inbox.api? ? account_smtp_delivery_options : {}
    return unless smtp_config_set_or_development? || @inbox.api?

    @messages = @conversation.messages.chat.select(&:conversation_transcriptable?)

    Rails.logger.info("Email sent from #{from_email_with_name} \
      to #{to_email} with subject #{@conversation.display_id} \
      #{I18n.t('conversations.reply.transcript_subject')} ")
    headers = {
      to: to_email,
      from: from_email_with_name,
      subject: "[##{@conversation.display_id}] #{I18n.t('conversations.reply.transcript_subject')}"
    }
    reply_to_email = @account.email_channels.find_by(smtp_enabled: true)&.email
    headers[:reply_to] = reply_to_email if reply_to_email.present?
    mail(headers.merge(delivery_options))
  end

  private

  def account_smtp_delivery_options
    return {} unless @account.email_transcript_enabled?

    channel = @account.email_channels.find_by(email: @account.support_email, smtp_enabled: true) ||
              @account.email_channels.find_by(smtp_enabled: true)
    return {} unless channel

    smtp_options = {
      address: channel.smtp_address,
      port: channel.smtp_port,
      user_name: channel.smtp_login,
      password: channel.smtp_password,
      domain: channel.smtp_domain,
      tls: channel.smtp_enable_ssl_tls,
      enable_starttls_auto: channel.smtp_enable_starttls_auto,
      openssl_verify_mode: channel.smtp_openssl_verify_mode,
      open_timeout: ENV['SMTP_OPEN_TIMEOUT'].presence || 15,
      read_timeout: ENV['SMTP_READ_TIMEOUT'].presence || 30,
      authentication: channel.smtp_authentication
    }
    { delivery_method: :smtp, delivery_method_options: smtp_options }
  end

  def account_support_from_email
    @account.support_email.presence ||
      @account.email_channels.find_by(smtp_enabled: true)&.email ||
      @account.email_channels.first&.email
  end

  def init_conversation_attributes(conversation)
    @conversation = conversation
    @account = @conversation.account
    @contact = @conversation.contact
    @agent = @conversation.assignee
    @inbox = @conversation.inbox
    @channel = @inbox.channel
    Current.account = @account
    Current.inbox = @inbox
  end

  def should_use_conversation_email_address?
    @inbox.inbox_type == 'Email' || inbound_email_enabled?
  end

  def conversation_already_viewed?
    # whether contact already saw the message on widget
    return unless @conversation.contact_last_seen_at
    return unless last_outgoing_message&.created_at

    @conversation.contact_last_seen_at > last_outgoing_message&.created_at
  end

  def last_outgoing_message
    @conversation.messages.chat.where.not(message_type: :incoming)&.last
  end

  def sender_name(sender_email)
    if @inbox.friendly?
      Email::SenderNameBuilder.new(
        account: @account,
        sender: current_message&.sender,
        sender_email: sender_email,
        sender_name: custom_sender_name,
        business_name: business_name
      ).build
    else
      format_email_with_name(business_name, sender_email)
    end
  end

  def current_message
    @message || @conversation.messages.outgoing.last
  end

  def custom_sender_name
    current_message&.sender&.available_name || @agent&.available_name || I18n.t('conversations.reply.email.header.notifications')
  end

  def business_name
    @inbox.sanitized_business_name
  end

  def from_email
    source = if @inbox.api?
               account_support_from_email
             elsif should_use_conversation_email_address?
               @account.support_email.presence || inbox_from_email_address
             else
               inbox_from_email_address
             end
    parse_email(source.presence || account_support_from_email)
  end

  def mail_subject
    subject = @message&.forwarded? ? forwarded_subject : @conversation.additional_attributes['mail_subject']
    return "[##{@conversation.display_id}] #{I18n.t('conversations.reply.email_subject')}" if subject.nil?
    return "Fwd: #{subject}" if @message&.forwarded?

    @conversation.messages.chat.count > 1 ? "Re: #{subject}" : subject
  end

  def reply_email
    if should_use_conversation_email_address?
      sender_name("reply+#{@conversation.uuid}@#{@account.inbound_email_domain}")
    else
      @inbox.email_address || @agent&.email
    end
  end

  def from_email_with_name
    sender_name(from_email)
  end

  def channel_email_with_name
    sender_name(@channel.email)
  end

  def inbox_from_email_address
    return @inbox.email_address if @inbox.email_address

    @account.support_email
  end

  def custom_message_id
    last_message = @message || @messages&.last
    return "<forward/#{last_message.id}@#{channel_email_domain}>" if last_message&.forwarded?

    "<conversation/#{@conversation.uuid}/messages/#{last_message&.id}@#{channel_email_domain}>"
  end

  def in_reply_to_email
    return if @message&.forwarded?

    conversation_reply_email_id || "<account/#{@account.id}/conversation/#{@conversation.uuid}@#{channel_email_domain}>"
  end

  def conversation_reply_email_id
    # Find the last incoming message's message_id to reply to
    content_attributes = @conversation.messages.incoming.last&.content_attributes

    if content_attributes && content_attributes['email'] && content_attributes['email']['message_id']
      return "<#{content_attributes['email']['message_id']}>"
    end

    nil
  end

  def references_header
    build_references_header(@conversation, in_reply_to_email).presence
  end

  def forwarded_subject
    forwarded_message = @conversation.messages.find_by(id: @message.content_attributes['forwarded_message_id'])
    forwarded_message&.content_attributes&.dig('email', 'subject').presence || @conversation.additional_attributes['mail_subject']
  end

  def cc_bcc_emails
    content_attributes = current_message&.content_attributes

    return [] unless content_attributes
    return [] unless content_attributes[:cc_emails] || content_attributes[:bcc_emails]

    [content_attributes[:cc_emails], content_attributes[:bcc_emails]]
  end

  def to_emails_from_content_attributes
    content_attributes = current_message&.content_attributes

    return [] unless content_attributes
    return [] unless content_attributes[:to_emails]

    content_attributes[:to_emails]
  end

  def to_emails
    # if there is no to_emails from content_attributes, send it to @contact&.email
    to_emails_from_content_attributes.presence || [@contact&.email]
  end

  def inbound_email_enabled?
    @inbound_email_enabled ||= @account.feature_enabled?('inbound_emails') && @account.inbound_email_domain
                                                                                      .present? && @account.support_email.present?
  end

  def choose_layout
    return 'mailer/base' if branded_email_layout_action?
    return false if action_name == 'reply_without_summary' || action_name == 'email_reply'

    'mailer/base'
  end

  def branded_email_layout_action?
    return false unless action_name.in?(%w[email_reply reply_without_summary])
    return @inbox.branded_email_layout_available? if @inbox&.email?

    @account&.feature_enabled?(:branded_email_templates) && EmailTemplate.account_branded_layout_template_for(@account).present?
  end

  def liquid_droppables
    super.merge({
                  agent: current_message&.sender || @agent,
                  contact: @contact,
                  message: @message || @messages&.last
                })
  end
end
