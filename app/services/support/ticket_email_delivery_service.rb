class Support::TicketEmailDeliveryService
  class DeliveryError < StandardError; end

  API_URL = 'https://api.resend.com/emails'.freeze

  def initialize(conversation:, to_email:, http_client: HTTParty)
    @conversation = conversation
    @account = conversation.account
    @to_email = to_email.to_s.strip.downcase
    @http_client = http_client
  end

  def perform
    channel = resend_channel
    raise DeliveryError, 'Resend email channel is not configured' unless channel

    mail = ConversationReplyMailer.with(account: @account)
                                 .conversation_transcript(@conversation, @to_email)
                                 .message
    raise DeliveryError, 'Unable to render ticket transcript' if mail.class.name.end_with?('NullMail')

    response = @http_client.post(
      API_URL,
      headers: {
        'Authorization' => "Bearer #{channel.smtp_password}",
        'Content-Type' => 'application/json'
      },
      body: payload(mail, channel).to_json,
      timeout: 20
    )
    raise DeliveryError, delivery_error(response) unless response.success?

    { status: 'sent', id: response.parsed_response['id'] }
  end

  private

  def resend_channel
    @account.email_channels.find do |channel|
      channel.smtp_enabled &&
        channel.smtp_address == 'smtp.resend.com' &&
        channel.smtp_password.to_s.start_with?('re_')
    end
  end

  def payload(mail, channel)
    {
      from: channel.email,
      to: [@to_email],
      reply_to: channel.email,
      subject: mail.subject,
      html: mail.html_part&.decoded || mail.body.decoded,
      text: mail.text_part&.decoded
    }.compact
  end

  def delivery_error(response)
    message = response.parsed_response.is_a?(Hash) ? response.parsed_response['message'] : nil
    message.presence || "Resend delivery failed with HTTP #{response.code}"
  end
end
