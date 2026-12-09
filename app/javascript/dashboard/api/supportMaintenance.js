/* global axios */
import ApiClient from './ApiClient';

class SupportMaintenanceAPI extends ApiClient {
  constructor() {
    super('support_maintenance', { accountScoped: true });
  }

  syncFaqs(portalSlug) {
    const body = portalSlug ? { portal_slug: portalSlug } : {};
    return axios.post(`${this.url}/faq_sync`, body);
  }

  purgeMemory(confirm) {
    return axios.post(`${this.url}/memory_purge`, { confirm });
  }

  purgeConversations(confirm) {
    return axios.post(`${this.url}/conversations_purge`, { confirm });
  }
}

export default new SupportMaintenanceAPI();
