class SupportFaqSyncJob < ApplicationJob
  queue_as :low

  def perform(account_id, actor_id, auth, portal_slug = nil)
    account = Account.find(account_id)
    actor = User.find(actor_id)
    account_user = account.account_users.find_by!(user_id: actor.id)
    raise Pundit::NotAuthorizedError unless account_user.administrator?
    raise Pundit::NotAuthorizedError unless auth['uid'] == actor.email

    SupportFaqSyncService.new(account, auth, portal_slug).perform
  ensure
    actor&.update_columns(tokens: {}) if defined?(actor) && actor
  end
end
