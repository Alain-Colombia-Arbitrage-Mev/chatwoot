class Support::MaintenanceService
  def initialize(account, action, confirmation, access_token)
    @account = account
    @action = action
    @confirmation = confirmation
    @access_token = access_token
  end

  def perform
    response = HTTParty.post(
      "#{ENV.fetch('SUPPORT_AGENT_INTERNAL_URL').delete_suffix('/')}/maintenance/#{@action.tr('_', '/')}",
      headers: {
        'Authorization' => "Bearer #{ENV.fetch('SUPPORT_MAINTENANCE_TOKEN')}",
        'Content-Type' => 'application/json'
      },
      body: {
        account_id: @account.id,
        confirm: @confirmation,
        chatwoot_api_token: @access_token&.token
      }.compact.to_json,
      timeout: 300
    )
    Rails.logger.info(JSON.generate(event: 'support_maintenance', action: @action,
                                     account_id: @account.id, status: response.code))
    response
  rescue HTTParty::Error, SocketError, Timeout::Error => e
    Rails.logger.error(JSON.generate(event: 'support_maintenance_failed', action: @action,
                                     account_id: @account.id, error: e.class.name))
    raise
  end
end
