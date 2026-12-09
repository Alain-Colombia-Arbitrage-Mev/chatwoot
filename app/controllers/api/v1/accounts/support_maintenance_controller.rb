class Api::V1::Accounts::SupportMaintenanceController < Api::V1::Accounts::BaseController
  before_action :ensure_administrator

  def faq_sync
    enqueue_maintenance('faq_sync', portal_slug: params[:portal_slug])
  end

  def memory_purge
    return render json: { error: 'confirmation_mismatch' }, status: :unprocessable_entity unless confirmation_matches?(memory_confirmation)

    enqueue_maintenance('memory_purge', confirmation: params[:confirm])
  end

  def conversations_purge
    return render json: { error: 'confirmation_mismatch' }, status: :unprocessable_entity unless confirmation_matches?(conversation_confirmation)

    enqueue_maintenance('conversations_purge', confirmation: params[:confirm])
  end

  def unanswered_questions
    service_url = ENV.fetch('SUPPORT_AGENT_INTERNAL_URL', '').presence
    service_token = ENV.fetch('SUPPORT_MAINTENANCE_TOKEN', '').presence
    return render json: { error: 'Support maintenance is not configured' }, status: :service_unavailable unless service_url && service_token

    response = HTTParty.get(
      "#{service_url.delete_suffix('/')}/maintenance/unanswered",
      query: { account_id: Current.account.id, limit: params[:limit] || 100 },
      headers: { 'Authorization' => "Bearer #{service_token}" },
      timeout: 60
    )
    render json: response.parsed_response.presence || { error: 'Support maintenance returned an empty response' },
           status: response.code
  rescue HTTParty::Error, SocketError, Timeout::Error
    render json: { error: 'Support maintenance service unavailable' }, status: :bad_gateway
  end

  private

  def ensure_administrator
    head :forbidden unless Current.account_user&.administrator?
  end

  def confirmation_matches?(expected)
    String(params[:confirm]).strip == expected
  end

  def memory_confirmation
    "BORRAR MEMORIA #{Current.account.id}"
  end

  def conversation_confirmation
    "BORRAR CONVERSACIONES #{Current.account.id}"
  end

  def enqueue_maintenance(action, confirmation: nil, portal_slug: nil)
    SupportMaintenanceJob.perform_later(
      Current.account.id,
      current_user.id,
      action,
      confirmation,
      portal_slug
    )
    render json: { status: 'queued', account_id: Current.account.id, action: action }, status: :accepted
  end
end
