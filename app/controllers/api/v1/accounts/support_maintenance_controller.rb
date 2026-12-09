class Api::V1::Accounts::SupportMaintenanceController < Api::V1::Accounts::BaseController
  before_action :ensure_administrator

  def faq_sync
    auth = current_user.create_new_auth_token
    SupportFaqSyncJob.perform_later(
      Current.account.id,
      current_user.id,
      auth['access-token'],
      auth['client'],
      auth['uid'],
      auth['token-type'],
      params[:portal_slug]
    )
    render json: { status: 'queued', account_id: Current.account.id }, status: :accepted
  end

  def memory_purge
    proxy_to_support_agent('/maintenance/memory/purge', confirm: params[:confirm])
  end

  def conversations_purge
    proxy_to_support_agent('/maintenance/conversations/purge', confirm: params[:confirm])
  end

  private

  def ensure_administrator
    head :forbidden unless Current.account_user&.administrator?
  end

  def proxy_to_support_agent(path, payload)
    service_url = ENV.fetch('SUPPORT_AGENT_INTERNAL_URL', '').presence
    service_token = ENV.fetch('SUPPORT_MAINTENANCE_TOKEN', '').presence
    unless valid_service_url?(service_url) && service_token
      return render json: { error: 'Support maintenance is not configured' }, status: :service_unavailable
    end

    auth = current_user.create_new_auth_token
    response = HTTParty.post(
      "#{service_url.delete_suffix('/')}#{path}",
      headers: {
        'Authorization' => "Bearer #{service_token}",
        'Content-Type' => 'application/json'
      },
      body: {
        account_id: Current.account.id,
        chatwoot_auth: auth,
        **payload
      }.to_json,
      timeout: 120
    )
    body = response.parsed_response.presence || { error: 'Support maintenance returned an empty response' }
    render json: body, status: response.code
  rescue HTTParty::Error, SocketError, Timeout::Error
    render json: { error: 'Support maintenance service unavailable' }, status: :bad_gateway
  end

  def valid_service_url?(value)
    uri = URI.parse(value.to_s)
    uri.is_a?(URI::HTTP) && uri.host.present?
  rescue URI::InvalidURIError
    false
  end
end
