class SupportFaqSyncJob < ApplicationJob
  queue_as :low

  def perform(account_id, actor_id, portal_slug = nil)
    account = Account.find(account_id)
    actor = User.find(actor_id)
    account_user = account.account_users.find_by!(user_id: actor.id)
    raise Pundit::NotAuthorizedError unless account_user.administrator?

    Support::FaqSyncService.new(account, actor, portal_slug).perform
  end
end
