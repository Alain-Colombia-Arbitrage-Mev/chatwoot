class Support::FaqSyncService
  def initialize(account, auth, portal_slug = nil)
    @account = account
    @auth = auth
    @portal_slug = portal_slug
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
        chatwoot_auth: @auth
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
