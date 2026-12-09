class Api::V1::Accounts::SupportMaintenanceController < Api::V1::Accounts::BaseController
  before_action :ensure_administrator

  def faq_sync
    enqueue_maintenance('faq_sync', portal_slug: params[:portal_slug])
  end

  def memory_purge
    enqueue_maintenance('memory_purge', confirmation: params[:confirm])
  end

  def conversations_purge
    enqueue_maintenance('conversations_purge', confirmation: params[:confirm])
  end

  private

  def ensure_administrator
    head :forbidden unless Current.account_user&.administrator?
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
