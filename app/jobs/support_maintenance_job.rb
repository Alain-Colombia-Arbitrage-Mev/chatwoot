class SupportMaintenanceJob < ApplicationJob
  queue_as :low

  def perform(account_id, actor_id, action, confirmation = nil, portal_slug = nil)
    account = Account.find(account_id)
    actor = User.find(actor_id)
    account_user = account.account_users.find_by!(user_id: actor.id)
    raise Pundit::NotAuthorizedError unless account_user.administrator?
    raise ArgumentError, 'unsupported maintenance action' unless %w[faq_sync memory_purge conversations_purge].include?(action)

    access_token = AccessToken.find_or_initialize_by(owner: actor)
    created = access_token.new_record?
    access_token.save! if created

    Support::FaqSyncService.new(account, actor, portal_slug, access_token).perform if action == 'faq_sync'
    if %w[memory_purge conversations_purge].include?(action)
      Support::MaintenanceService.new(account, action, confirmation, access_token).perform
    end
  ensure
    access_token.destroy if defined?(created) && created && access_token
  end
end
