class Support::FaqSyncService
  def initialize(account, actor, portal_slug, access_token)
    @account = account
    @actor = actor
    @portal_slug = portal_slug
    @access_token = access_token
  end

  def perform
    response = HTTParty.post(
      "#{ENV.fetch('SUPPORT_AGENT_INTERNAL_URL').delete_suffix('/')}/maintenance/faq/sync",
      headers: {
        'Authorization' => "Bearer #{ENV.fetch('SUPPORT_MAINTENANCE_TOKEN')}",
        'Content-Type' => 'application/json'
      },
      body: {
        account_id: @account.id,
        portal_slug: @portal_slug,
        chatwoot_api_token: @access_token.token
      }.compact.to_json,
      timeout: 300
    )
    Rails.logger.info(JSON.generate(event: 'support_faq_sync', account_id: @account.id, status: response.code))
    response
  rescue HTTParty::Error, SocketError, Timeout::Error => e
    Rails.logger.error(JSON.generate(event: 'support_faq_sync_failed', account_id: @account.id, error: e.class.name))
    raise
  end
end
