require 'rails_helper'

RSpec.describe Support::TicketEmailDeliveryService do
  let(:account) { create(:account) }
  let!(:email_channel) do
    create(
      :channel_email,
      account: account,
      email: 'soporte@dracma.club',
      smtp_enabled: true,
      smtp_address: 'smtp.resend.com',
      smtp_port: 587,
      smtp_login: 'resend',
      smtp_password: 're_test_key'
    )
  end
  let(:api_channel) { create(:channel_api, account: account) }
  let(:conversation) do
    create(
      :conversation,
      account: account,
      inbox: api_channel.inbox,
      custom_attributes: { support_source_conversation_id: 25 }
    )
  end
  let(:response) { instance_double(HTTParty::Response, success?: true, parsed_response: { 'id' => 'email-123' }) }
  let(:http_client) { class_double(HTTParty, post: response) }

  before do
    create(:message, account: account, conversation: conversation, content: 'Ticket body', message_type: :incoming)
  end

  it 'sends the rendered transcript through the Resend HTTPS API' do
    result = described_class.new(
      conversation: conversation,
      to_email: 'soporte@dracma.club',
      http_client: http_client
    ).perform

    expect(result).to eq(status: 'sent', id: 'email-123')
    expect(http_client).to have_received(:post) do |url, options|
      expect(url).to eq('https://api.resend.com/emails')
      expect(options[:headers]['Authorization']).to eq('Bearer re_test_key')
      body = JSON.parse(options[:body])
      expect(body['from']).to eq('soporte@dracma.club')
      expect(body['to']).to eq(['soporte@dracma.club'])
      expect(body['html']).to include('Ticket body')
    end
  end

  it 'fails closed when Resend rejects the message' do
    failed_response = instance_double(
      HTTParty::Response,
      success?: false,
      code: 422,
      parsed_response: { 'message' => 'Invalid from address' }
    )
    failed_client = class_double(HTTParty, post: failed_response)

    expect do
      described_class.new(
        conversation: conversation,
        to_email: 'soporte@dracma.club',
        http_client: failed_client
      ).perform
    end.to raise_error(described_class::DeliveryError, 'Invalid from address')
  end
end
