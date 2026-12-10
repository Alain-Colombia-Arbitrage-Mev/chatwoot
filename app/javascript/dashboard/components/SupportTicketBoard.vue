<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { formatNumber } from '@chatwoot/utils';

import Button from 'dashboard/components-next/button/Button.vue';
import Checkbox from 'dashboard/components-next/checkbox/Checkbox.vue';
import Dialog from 'dashboard/components-next/dialog/Dialog.vue';
import Icon from 'dashboard/components-next/icon/Icon.vue';
import NextInput from 'dashboard/components-next/input/Input.vue';
import TimeAgo from 'dashboard/components/ui/TimeAgo.vue';
import { getLastMessage } from 'dashboard/helper/conversationHelper';
import SupportMaintenanceAPI from 'dashboard/api/supportMaintenance';
import { useAdmin } from 'dashboard/composables/useAdmin';
import { useAlert } from 'dashboard/composables';

const props = defineProps({
  tickets: { type: Array, default: () => [] },
  agents: { type: Array, default: () => [] },
  teams: { type: Array, default: () => [] },
  inboxes: { type: Array, default: () => [] },
  isLoading: { type: Boolean, default: false },
  isAllMode: { type: Boolean, default: false },
  showEndOfListMessage: { type: Boolean, default: false },
  selectedTicketIds: { type: Array, default: () => [] },
});

const emit = defineEmits([
  'showAllTickets',
  'openTicket',
  'assignAgent',
  'assignTeam',
  'changePriority',
  'changeStatus',
  'changeEscalation',
  'loadMore',
  'refresh',
  'bulkCloseTickets',
  'bulkEscalateTickets',
  'update:selectedTicketIds',
]);

const { t } = useI18n();
const { isAdmin } = useAdmin();
const route = useRoute();
const searchQuery = ref('');
const activeBoardFilter = ref('all');
const maintenanceAction = ref('');
const maintenanceDialogOpen = ref(false);
const maintenanceConfirmation = ref('');
const maintenanceLoading = ref(false);
const maintenanceDialogRef = ref(null);
const unansweredQuestions = ref([]);
const unansweredLoading = ref(false);
const showUnansweredQuestions = ref(false);

const ACTIVE_STATUSES = new Set(['open', 'pending', 'snoozed']);
const STATUS_OPTIONS = ['open', 'pending', 'snoozed', 'resolved'];
const PRIORITY_OPTIONS = ['', 'urgent', 'high', 'medium', 'low'];
const PRIORITY_RANK = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};
const DESTRUCTIVE_ACTIONS = new Set(['purgeMemory', 'purgeConversations']);
const MAINTENANCE_CONFIRMATIONS = {
  purgeMemory: accountId => `BORRAR MEMORIA ${accountId}`,
  purgeConversations: accountId => `BORRAR CONVERSACIONES ${accountId}`,
};
const accountId = computed(() => {
  const id = Number(route.params.accountId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
});
const expectedMaintenanceConfirmation = computed(() => {
  const buildConfirmation = MAINTENANCE_CONFIRMATIONS[maintenanceAction.value];
  return accountId.value && buildConfirmation
    ? buildConfirmation(accountId.value)
    : '';
});
const maintenanceConfirmDisabled = computed(
  () =>
    DESTRUCTIVE_ACTIONS.has(maintenanceAction.value) &&
    maintenanceConfirmation.value.trim() !==
      expectedMaintenanceConfirmation.value
);
const ESCALATION_LABELS = new Set([
  'dracma_ticket_escalated',
  'dracma_ai_escalate',
  'mb_ticket_escalated',
  'mb_ai_escalate',
]);
const ESCALATION_TRUE_ATTRIBUTES = [
  'support_escalated',
  'dracma_escalated',
  'mb_escalated',
  'ai_escalate',
];
const ESCALATION_FALSE_ATTRIBUTES = [
  'support_escalated',
  'dracma_escalated',
  'mb_escalated',
];

function ticketAssigneeId(ticket) {
  return Number(ticket.meta?.assignee?.id || ticket.assignee_id) || 0;
}

function ticketTeamId(ticket) {
  return Number(ticket.meta?.team?.id || ticket.team_id) || 0;
}

function ticketInbox(ticket) {
  return props.inboxes.find(inbox => inbox.id === Number(ticket.inbox_id));
}

function ticketContact(ticket) {
  return ticket.meta?.sender || {};
}

function ticketSubject(ticket) {
  const subject =
    ticket.additional_attributes?.mail_subject ||
    ticket.custom_attributes?.subject ||
    ticket.custom_attributes?.asunto ||
    '';
  const lastMessage = getLastMessage(ticket);
  return subject || lastMessage?.content || t('CHAT_LIST.NO_CONTENT');
}

function ticketLabels(ticket) {
  return (ticket.labels || [])
    .filter(label => label && !String(label).startsWith('csat'))
    .slice(0, 3);
}

function ticketTrackingCode(ticket) {
  return (
    ticket.custom_attributes?.support_ticket_last_tracking_code ||
    ticket.custom_attributes?.support_ticket_tracking_code ||
    ''
  );
}

function normalizedLabels(ticket) {
  return (ticket.labels || []).map(label => String(label).toLowerCase());
}

function activityAt(ticket) {
  return Number(ticket.timestamp || ticket.last_activity_at || 0);
}

function priorityRank(ticket) {
  return PRIORITY_RANK[ticket.priority] ?? 9;
}

function ticketIsExplicitlyNotEscalated(ticket) {
  const attrs = ticket.custom_attributes || {};
  if (
    String(attrs.support_escalation_state || '').toLowerCase() ===
    'not_escalated'
  ) {
    return true;
  }
  return ESCALATION_FALSE_ATTRIBUTES.some(key => attrs[key] === false);
}

function ticketIsEscalated(ticket) {
  if (ticketIsExplicitlyNotEscalated(ticket)) return false;

  const attrs = ticket.custom_attributes || {};
  const hasEscalationAttribute = ESCALATION_TRUE_ATTRIBUTES.some(
    key => attrs[key] === true || attrs[key] === 'true'
  );
  if (
    hasEscalationAttribute ||
    String(attrs.support_escalation_state || '').toLowerCase() === 'escalated'
  ) {
    return true;
  }

  return normalizedLabels(ticket).some(label => ESCALATION_LABELS.has(label));
}

function ticketNeedsRouting(ticket) {
  return (
    ticketIsEscalated(ticket) &&
    !ticketAssigneeId(ticket) &&
    !ticketTeamId(ticket)
  );
}

function booleanAttribute(value) {
  return value === true || value === 'true';
}

function ticketHasResolutionReview(ticket) {
  const attrs = ticket.custom_attributes || {};
  return (
    booleanAttribute(attrs.support_resolution_reviewed) ||
    Object.prototype.hasOwnProperty.call(attrs, 'support_resolution_complete')
  );
}

function ticketIsResolutive(ticket) {
  return booleanAttribute(
    ticket.custom_attributes?.support_resolution_complete
  );
}

function ticketHasEnded(ticket) {
  return booleanAttribute(ticket.custom_attributes?.support_conversation_ended);
}

function resolutionReviewLabel(ticket) {
  if (!ticketHasResolutionReview(ticket)) {
    return t('CHAT_LIST.TICKET_BOARD.REVIEW.UNREVIEWED');
  }

  return ticketIsResolutive(ticket)
    ? t('CHAT_LIST.TICKET_BOARD.REVIEW.RESOLUTIVE')
    : t('CHAT_LIST.TICKET_BOARD.REVIEW.NOT_RESOLUTIVE');
}

function endedReviewLabel(ticket) {
  if (!ticketHasResolutionReview(ticket)) {
    return t('CHAT_LIST.TICKET_BOARD.REVIEW.UNREVIEWED');
  }

  return ticketHasEnded(ticket)
    ? t('CHAT_LIST.TICKET_BOARD.REVIEW.ENDED')
    : t('CHAT_LIST.TICKET_BOARD.REVIEW.NOT_ENDED');
}

function reviewBadgeClass(ticket, matched) {
  if (!ticketHasResolutionReview(ticket)) {
    return 'bg-n-slate-3 text-n-slate-11';
  }

  return matched
    ? 'bg-n-teal-3 text-n-teal-11'
    : 'bg-n-amber-3 text-n-amber-11';
}

function ticketIdLabel(ticket) {
  return `#${ticket.display_id || ticket.id}`;
}

function labelName(label) {
  return `#${label}`;
}

function statusLabel(status) {
  switch (status) {
    case 'open':
      return t('CHAT_LIST.CHAT_STATUS_FILTER_ITEMS.open.TEXT');
    case 'pending':
      return t('CHAT_LIST.CHAT_STATUS_FILTER_ITEMS.pending.TEXT');
    case 'snoozed':
      return t('CHAT_LIST.CHAT_STATUS_FILTER_ITEMS.snoozed.TEXT');
    case 'resolved':
      return t('CHAT_LIST.CHAT_STATUS_FILTER_ITEMS.resolved.TEXT');
    default:
      return status;
  }
}

function priorityLabel(priority) {
  if (!priority) return t('CONVERSATION.PRIORITY.OPTIONS.NONE');
  switch (priority) {
    case 'urgent':
      return t('CONVERSATION.PRIORITY.OPTIONS.URGENT');
    case 'high':
      return t('CONVERSATION.PRIORITY.OPTIONS.HIGH');
    case 'medium':
      return t('CONVERSATION.PRIORITY.OPTIONS.MEDIUM');
    case 'low':
      return t('CONVERSATION.PRIORITY.OPTIONS.LOW');
    default:
      return priority;
  }
}

function escalationLabel(ticket) {
  return ticketIsEscalated(ticket)
    ? t('CHAT_LIST.TICKET_BOARD.ESCALATION.ESCALATED')
    : t('CHAT_LIST.TICKET_BOARD.ESCALATION.NOT_ESCALATED');
}

function searchableText(ticket) {
  const contact = ticketContact(ticket);
  return [
    ticket.id,
    contact.name,
    contact.email,
    contact.phone_number,
    ticketSubject(ticket),
    ticketInbox(ticket)?.name,
    ticket.meta?.assignee?.name,
    ticket.meta?.team?.name,
    escalationLabel(ticket),
    ...(ticket.labels || []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function escalationIcon(ticket) {
  return ticketIsEscalated(ticket)
    ? 'i-lucide-triangle-alert'
    : 'i-lucide-shield-check';
}

function escalationBadgeClass(ticket) {
  return ticketIsEscalated(ticket)
    ? 'bg-n-amber-3 text-n-amber-11 outline-n-amber-7'
    : 'bg-n-slate-3 text-n-slate-11 outline-n-weak';
}

function matchesBoardFilter(ticket) {
  switch (activeBoardFilter.value) {
    case 'active':
      return ACTIVE_STATUSES.has(ticket.status);
    case 'pending':
      return ticket.status === 'pending';
    case 'resolved':
      return ticket.status === 'resolved';
    case 'not_resolutive':
      return ticketHasResolutionReview(ticket) && !ticketIsResolutive(ticket);
    case 'escalated':
      return ticketIsEscalated(ticket);
    case 'unassigned':
      return !ticketAssigneeId(ticket);
    case 'all':
      return true;
    default:
      return true;
  }
}

const routableAgents = computed(() =>
  props.agents.filter(agent => agent.confirmed !== false)
);

const activeCasesCount = computed(
  () =>
    props.tickets.filter(ticket => ACTIVE_STATUSES.has(ticket.status)).length
);

const pendingCount = computed(
  () => props.tickets.filter(ticket => ticket.status === 'pending').length
);

const resolvedCount = computed(
  () => props.tickets.filter(ticket => ticket.status === 'resolved').length
);

const notResolutiveCount = computed(
  () =>
    props.tickets.filter(
      ticket => ticketHasResolutionReview(ticket) && !ticketIsResolutive(ticket)
    ).length
);

const escalatedCount = computed(
  () => props.tickets.filter(ticket => ticketIsEscalated(ticket)).length
);

const unassignedCount = computed(
  () => props.tickets.filter(ticket => !ticketAssigneeId(ticket)).length
);

function boardFilterValue(key) {
  switch (key) {
    case 'active':
      return activeCasesCount.value;
    case 'pending':
      return pendingCount.value;
    case 'resolved':
      return resolvedCount.value;
    case 'not_resolutive':
      return notResolutiveCount.value;
    case 'escalated':
      return escalatedCount.value;
    case 'unassigned':
      return unassignedCount.value;
    default:
      return props.tickets.length;
  }
}

const boardFilterItems = computed(() => [
  {
    key: 'all',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.ALL'),
    value: boardFilterValue('all'),
  },
  {
    key: 'active',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.ACTIVE'),
    value: boardFilterValue('active'),
  },
  {
    key: 'pending',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.PENDING'),
    value: boardFilterValue('pending'),
  },
  {
    key: 'resolved',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.RESOLVED'),
    value: boardFilterValue('resolved'),
  },
  {
    key: 'not_resolutive',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.NOT_RESOLUTIVE'),
    value: boardFilterValue('not_resolutive'),
  },
  {
    key: 'escalated',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.ESCALATED'),
    value: boardFilterValue('escalated'),
  },
  {
    key: 'unassigned',
    label: t('CHAT_LIST.TICKET_BOARD.FILTERS.UNASSIGNED'),
    value: boardFilterValue('unassigned'),
  },
]);

const PRIMARY_FILTER_KEYS = new Set(['all', 'active', 'pending', 'resolved']);
const SECONDARY_FILTER_KEYS = new Set([
  'not_resolutive',
  'escalated',
  'unassigned',
]);
const primaryBoardFilters = computed(() =>
  boardFilterItems.value.filter(item => PRIMARY_FILTER_KEYS.has(item.key))
);
const secondaryBoardFilters = computed(() =>
  boardFilterItems.value.filter(item => SECONDARY_FILTER_KEYS.has(item.key))
);
const selectedSecondaryFilter = computed(() =>
  SECONDARY_FILTER_KEYS.has(activeBoardFilter.value)
    ? activeBoardFilter.value
    : ''
);
const secondaryFilterLabel = computed(() => {
  const selected = secondaryBoardFilters.value.find(
    item => item.key === activeBoardFilter.value
  );
  return selected?.label || t('CHAT_LIST.TICKET_BOARD.FILTERS.MORE');
});

function onSecondaryFilterChange(event) {
  if (event.target.value) activeBoardFilter.value = event.target.value;
}

const visibleTickets = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  const tickets = props.tickets.filter(ticket => {
    if (!matchesBoardFilter(ticket)) return false;
    return query ? searchableText(ticket).includes(query) : true;
  });

  return [...tickets].sort((a, b) => {
    const escalationDiff =
      Number(ticketIsEscalated(b)) - Number(ticketIsEscalated(a));
    if (escalationDiff !== 0) return escalationDiff;
    const priorityDiff = priorityRank(a) - priorityRank(b);
    if (priorityDiff !== 0) return priorityDiff;
    return activityAt(b) - activityAt(a);
  });
});

const selectedTicketIdSet = computed(() => new Set(props.selectedTicketIds));
const selectedVisibleTickets = computed(() =>
  visibleTickets.value.filter(ticket =>
    selectedTicketIdSet.value.has(ticket.id)
  )
);
const selectedVisibleCount = computed(
  () => selectedVisibleTickets.value.length
);
const allVisibleTicketsSelected = computed(
  () =>
    visibleTickets.value.length > 0 &&
    visibleTickets.value.every(ticket =>
      selectedTicketIdSet.value.has(ticket.id)
    )
);
const someVisibleTicketsSelected = computed(
  () => selectedVisibleCount.value > 0 && !allVisibleTicketsSelected.value
);

watch(visibleTickets, tickets => {
  const visibleIds = new Set(tickets.map(ticket => ticket.id));
  const retainedIds = props.selectedTicketIds.filter(id => visibleIds.has(id));
  if (
    retainedIds.length !== props.selectedTicketIds.length ||
    retainedIds.some((id, index) => id !== props.selectedTicketIds[index])
  ) {
    emit('update:selectedTicketIds', retainedIds);
  }
});

function onAgentChange(ticket, event) {
  const agentId = Number(event.target.value) || null;
  emit('assignAgent', { ticket, agentId });
}

function onTeamChange(ticket, event) {
  const teamId = Number(event.target.value) || null;
  emit('assignTeam', { ticket, teamId });
}

function onPriorityChange(ticket, event) {
  emit('changePriority', {
    ticket,
    priority: event.target.value || null,
  });
}

function onStatusChange(ticket, event) {
  emit('changeStatus', {
    ticket,
    status: event.target.value,
  });
}

function onEscalationChange(ticket, escalated) {
  emit('changeEscalation', { ticket, escalated });
}

function updateSelection(ticketIds) {
  emit('update:selectedTicketIds', [...new Set(ticketIds)]);
}

function toggleTicketSelection(ticketId, checked) {
  const nextSelection = new Set(props.selectedTicketIds);
  if (checked) {
    nextSelection.add(ticketId);
  } else {
    nextSelection.delete(ticketId);
  }
  updateSelection([...nextSelection]);
}

function toggleAllVisibleTickets(checked) {
  updateSelection(checked ? visibleTickets.value.map(ticket => ticket.id) : []);
}

function requestBulkClose() {
  if (!selectedVisibleTickets.value.length) return;
  emit('bulkCloseTickets', selectedVisibleTickets.value);
}

function requestBulkEscalation() {
  if (!selectedVisibleTickets.value.length) return;
  emit('bulkEscalateTickets', selectedVisibleTickets.value);
}

async function syncFaqs() {
  maintenanceLoading.value = true;
  try {
    await SupportMaintenanceAPI.syncFaqs();
    useAlert(t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_QUEUED'));
  } catch (error) {
    useAlert(
      error?.response?.data?.error ||
        t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_FAILED')
    );
  } finally {
    maintenanceLoading.value = false;
  }
}

async function loadUnansweredQuestions() {
  unansweredLoading.value = true;
  showUnansweredQuestions.value = true;
  try {
    const { data } = await SupportMaintenanceAPI.unansweredQuestions(50);
    unansweredQuestions.value = data.questions || [];
  } catch (error) {
    useAlert(
      error?.response?.data?.error ||
        t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED_FAILED')
    );
  } finally {
    unansweredLoading.value = false;
  }
}

function openMaintenanceDialog(action) {
  maintenanceAction.value = action;
  maintenanceConfirmation.value = '';
  maintenanceDialogRef.value?.open();
  maintenanceDialogOpen.value = true;
}

function closeMaintenanceDialog() {
  maintenanceDialogOpen.value = false;
  maintenanceConfirmation.value = '';
}

async function confirmMaintenance() {
  if (maintenanceConfirmDisabled.value || !isAdmin.value) return;
  maintenanceLoading.value = true;
  try {
    if (maintenanceAction.value === 'purgeMemory') {
      await SupportMaintenanceAPI.purgeMemory(maintenanceConfirmation.value);
      useAlert(t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.MEMORY_QUEUED'));
    } else {
      await SupportMaintenanceAPI.purgeConversations(
        maintenanceConfirmation.value
      );
      useAlert(t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONVERSATIONS_QUEUED'));
      emit('refresh');
    }
    maintenanceDialogRef.value?.close();
    closeMaintenanceDialog();
  } catch (error) {
    useAlert(
      error?.response?.data?.error ||
        t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.PURGE_FAILED')
    );
  } finally {
    maintenanceLoading.value = false;
  }
}
</script>

<template>
  <section class="flex flex-col flex-1 min-h-0 bg-n-surface-1">
    <header class="flex-shrink-0 border-y border-n-weak bg-n-surface-2">
      <div class="flex flex-wrap items-center gap-3 px-4 py-3">
        <div
          class="flex items-center min-w-0 gap-3 flex-1 basis-full sm:basis-0"
        >
          <span
            class="inline-flex items-center justify-center flex-shrink-0 rounded-xl size-9 bg-n-brand/10 text-n-brand"
          >
            <Icon icon="i-lucide-tickets" class="size-4" />
          </span>
          <div class="min-w-0">
            <div class="flex items-center min-w-0 gap-2">
              <h2 class="m-0 text-base font-semibold truncate text-n-slate-12">
                {{ t('CHAT_LIST.TICKET_BOARD.CRM_TITLE') }}
              </h2>
              <span
                class="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-full bg-n-alpha-2 text-xxs font-semibold text-n-slate-11"
              >
                {{ formatNumber(tickets.length) }}
              </span>
            </div>
            <p class="m-0 mt-0.5 text-xs leading-5 truncate text-n-slate-11">
              {{ t('CHAT_LIST.TICKET_BOARD.SUBTITLE') }}
            </p>
          </div>
        </div>

        <div class="flex items-center flex-wrap gap-2 max-sm:w-full">
          <details v-if="isAdmin" class="relative">
            <summary
              class="inline-flex items-center h-8 gap-1.5 px-2.5 text-xs font-medium list-none rounded-lg cursor-pointer bg-n-alpha-black2 text-n-slate-11 hover:bg-n-alpha-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-n-brand [&::-webkit-details-marker]:hidden max-sm:w-full max-sm:justify-between"
            >
              <Icon icon="i-lucide-sliders-horizontal" class="size-4" />
              {{ t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.TOOLS') }}
              <Icon icon="i-lucide-chevron-down" class="size-3.5" />
            </summary>
            <div
              class="absolute z-30 p-3 mt-2 border shadow-xl start-0 top-full w-[min(18rem,calc(100vw-2rem))] rounded-xl border-n-container bg-n-surface-2 shadow-n-md sm:start-auto sm:end-0"
            >
              <div class="flex flex-col gap-1.5">
                <Button
                  size="sm"
                  color="teal"
                  variant="ghost"
                  justify="start"
                  icon="i-lucide-book-open-check"
                  :label="t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_FAQS')"
                  :is-loading="maintenanceLoading && !maintenanceDialogOpen"
                  class="w-full"
                  @click="syncFaqs"
                />
                <Button
                  size="sm"
                  color="slate"
                  variant="ghost"
                  justify="start"
                  icon="i-lucide-message-circle-question-mark"
                  :label="t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED')"
                  :is-loading="unansweredLoading"
                  class="w-full"
                  @click="loadUnansweredQuestions"
                />
              </div>
              <div class="pt-2 mt-2 border-t border-n-weak">
                <p
                  class="m-0 mb-1 text-xxs font-semibold uppercase text-n-slate-10"
                >
                  {{ t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.DANGER_ZONE') }}
                </p>
                <Button
                  size="sm"
                  color="amber"
                  variant="ghost"
                  justify="start"
                  icon="i-lucide-eraser"
                  :label="t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.PURGE_MEMORY')"
                  :disabled="maintenanceLoading"
                  class="w-full"
                  @click="openMaintenanceDialog('purgeMemory')"
                />
                <Button
                  size="sm"
                  color="ruby"
                  variant="ghost"
                  justify="start"
                  icon="i-lucide-trash-2"
                  :label="
                    t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.PURGE_CONVERSATIONS')
                  "
                  :disabled="maintenanceLoading"
                  class="w-full"
                  @click="openMaintenanceDialog('purgeConversations')"
                />
              </div>
            </div>
          </details>

          <Button
            size="sm"
            color="slate"
            variant="faded"
            icon="i-lucide-refresh-cw"
            :label="
              isAllMode
                ? t('CHAT_LIST.TICKET_BOARD.ALL_MODE')
                : t('CHAT_LIST.TICKET_BOARD.SHOW_ALL')
            "
            :is-loading="isLoading && !tickets.length"
            @click="emit('showAllTickets')"
          />
        </div>
      </div>

      <div
        class="flex flex-col gap-2 px-4 py-2 border-t border-n-weak xl:flex-row xl:items-center"
      >
        <div
          class="flex items-center min-w-0 gap-1 overflow-x-auto flex-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          :aria-label="t('CHAT_LIST.TICKET_BOARD.FILTER_ARIA')"
        >
          <button
            v-for="item in primaryBoardFilters"
            :key="item.key"
            type="button"
            class="inline-flex items-center flex-shrink-0 h-8 gap-1.5 px-2.5 text-xs font-medium transition-colors border-0 rounded-lg"
            :class="
              activeBoardFilter === item.key
                ? 'bg-n-brand/10 text-n-blue-11'
                : 'bg-transparent text-n-slate-11 hover:bg-n-alpha-2 hover:text-n-slate-12'
            "
            role="tab"
            :aria-selected="activeBoardFilter === item.key"
            @click="activeBoardFilter = item.key"
          >
            <span>{{ item.label }}</span>
            <span
              class="inline-flex items-center justify-center min-w-5 h-5 px-1 rounded-full text-xxs"
              :class="
                activeBoardFilter === item.key
                  ? 'bg-n-brand/15 text-n-blue-11'
                  : 'bg-n-alpha-2 text-n-slate-10'
              "
            >
              {{ formatNumber(item.value) }}
            </span>
          </button>

          <label class="relative flex-shrink-0 max-sm:pe-3">
            <span class="sr-only">
              {{ t('CHAT_LIST.TICKET_BOARD.FILTERS.MORE') }}
            </span>
            <select
              class="h-8 min-w-32 max-sm:min-w-30 ps-2.5 pe-8 text-xs font-medium border-0 rounded-lg appearance-none bg-n-alpha-black2 text-n-slate-11 hover:bg-n-alpha-2"
              :value="selectedSecondaryFilter"
              @change="onSecondaryFilterChange"
            >
              <option value="" disabled hidden>
                {{ secondaryFilterLabel }}
              </option>
              <option
                v-for="item in secondaryBoardFilters"
                :key="item.key"
                :value="item.key"
              >
                {{
                  t('CHAT_LIST.TICKET_BOARD.FILTERS.WITH_COUNT', {
                    label: item.label,
                    count: formatNumber(item.value),
                  })
                }}
              </option>
            </select>
            <Icon
              icon="i-lucide-chevron-down"
              class="absolute pointer-events-none size-3.5 text-n-slate-10 end-2.5 top-1/2 -translate-y-1/2"
            />
          </label>
        </div>

        <NextInput
          v-model="searchQuery"
          type="search"
          size="sm"
          class="w-full xl:w-80"
          custom-input-class="!ps-9"
          :placeholder="t('CHAT_LIST.TICKET_BOARD.SEARCH_PLACEHOLDER')"
        >
          <template #prefix>
            <Icon
              icon="i-lucide-search"
              class="absolute z-10 -translate-y-1/2 pointer-events-none size-4 text-n-slate-10 top-1/2 start-3"
            />
          </template>
        </NextInput>
      </div>

      <div
        v-if="showUnansweredQuestions"
        class="px-4 py-3 border-t border-n-weak bg-n-alpha-1"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="m-0 text-xs font-semibold text-n-slate-12">
            {{ t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED_TITLE') }}
          </p>
          <button
            type="button"
            class="p-1 border-0 rounded bg-transparent text-n-slate-11 hover:bg-n-alpha-2"
            :aria-label="t('DIALOG.BUTTONS.CLOSE')"
            @click="showUnansweredQuestions = false"
          >
            <Icon icon="i-lucide-x" class="size-4" />
          </button>
        </div>
        <p
          v-if="!unansweredLoading && !unansweredQuestions.length"
          class="m-0 mt-2 text-xs text-n-slate-11"
        >
          {{ t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED_EMPTY') }}
        </p>
        <ul v-else class="p-0 mt-2 mb-0 space-y-1 list-none">
          <li
            v-for="item in unansweredQuestions"
            :key="item.key"
            class="flex items-start justify-between gap-3 text-xs text-n-slate-12"
          >
            <span class="min-w-0 break-words">{{ item.question }}</span>
            <span class="flex-shrink-0 text-n-slate-11">
              {{
                t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED_COUNT', {
                  count: item.count,
                })
              }}
            </span>
          </li>
        </ul>
      </div>
    </header>

    <div
      v-if="selectedVisibleCount"
      class="flex flex-wrap items-center justify-between flex-shrink-0 gap-2 px-4 py-2 border-b border-n-weak bg-n-brand/5"
      role="toolbar"
      :aria-label="t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.TOOLBAR_ARIA')"
    >
      <p class="m-0 text-xs font-semibold text-n-slate-12">
        {{
          t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.SELECTED', {
            count: selectedVisibleCount,
          })
        }}
      </p>
      <div class="flex flex-wrap items-center gap-1.5">
        <Button
          size="xs"
          color="teal"
          variant="faded"
          icon="i-lucide-circle-check"
          :label="t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.CLOSE')"
          @click="requestBulkClose"
        />
        <Button
          size="xs"
          color="amber"
          variant="faded"
          icon="i-lucide-triangle-alert"
          :label="t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.ESCALATE')"
          @click="requestBulkEscalation"
        />
        <Button
          size="xs"
          color="slate"
          variant="ghost"
          icon="i-lucide-x"
          :label="t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.CLEAR')"
          @click="updateSelection([])"
        />
      </div>
    </div>

    <div
      class="flex items-center justify-between flex-shrink-0 gap-3 px-4 py-2 border-b border-n-weak bg-n-surface-1"
    >
      <label
        class="inline-flex items-center gap-2 text-xs font-medium cursor-pointer text-n-slate-11"
      >
        <Checkbox
          :model-value="allVisibleTicketsSelected"
          :indeterminate="someVisibleTicketsSelected"
          @change="toggleAllVisibleTickets($event.target.checked)"
        />
        {{ t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.SELECT_ALL') }}
      </label>
      <p class="m-0 text-xs text-n-slate-10">
        {{
          t('CHAT_LIST.TICKET_BOARD.VISIBLE_COUNT', {
            count: visibleTickets.length,
          })
        }}
      </p>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto">
      <div
        v-if="isLoading && !tickets.length"
        class="flex items-center justify-center px-6 py-16"
        role="status"
      >
        <Icon
          icon="i-lucide-loader-circle"
          class="size-6 text-n-brand animate-spin"
        />
        <span class="sr-only">{{ t('CHAT_LIST.LOADING') }}</span>
      </div>

      <div
        v-else-if="!visibleTickets.length"
        class="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center"
      >
        <span
          class="inline-flex items-center justify-center rounded-xl size-10 bg-n-alpha-2 text-n-slate-10"
        >
          <Icon icon="i-lucide-inbox" class="size-5" />
        </span>
        <p class="m-0 text-sm font-medium text-n-slate-12">
          {{ t('CHAT_LIST.TICKET_BOARD.EMPTY') }}
        </p>
        <p class="max-w-sm m-0 text-xs leading-5 text-n-slate-11">
          {{ t('CHAT_LIST.TICKET_BOARD.EMPTY_HINT') }}
        </p>
      </div>

      <ul v-else class="p-0 m-0 list-none">
        <li
          v-for="ticket in visibleTickets"
          :key="ticket.id"
          class="group border-b border-n-weak transition-colors cursor-pointer hover:bg-n-alpha-1 focus-within:bg-n-alpha-1"
          :class="{
            'bg-n-amber-2/70': ticketNeedsRouting(ticket),
            'bg-n-brand/5': selectedTicketIdSet.has(ticket.id),
          }"
          @click="emit('openTicket', ticket)"
        >
          <div
            class="grid items-start gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto]"
          >
            <div class="flex items-start min-w-0 gap-3">
              <label
                class="inline-flex items-center justify-center flex-shrink-0 cursor-pointer mt-1.5"
                :aria-label="
                  t('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.SELECT_TICKET', {
                    ticketId: ticket.display_id || ticket.id,
                  })
                "
                @click.stop
              >
                <Checkbox
                  :model-value="selectedTicketIdSet.has(ticket.id)"
                  @change="
                    toggleTicketSelection(ticket.id, $event.target.checked)
                  "
                />
              </label>

              <div class="min-w-0 flex-1">
                <div class="flex items-center min-w-0 gap-2">
                  <p class="m-0 text-sm font-semibold truncate text-n-slate-12">
                    {{
                      ticketContact(ticket).name || t('CHAT_LIST.NO_CONTENT')
                    }}
                  </p>
                  <span
                    class="inline-flex items-center flex-shrink-0 h-5 px-1.5 rounded-md bg-n-alpha-2 text-xxs font-medium text-n-slate-10"
                  >
                    {{ ticketIdLabel(ticket) }}
                  </span>
                  <span
                    v-if="ticketInbox(ticket)?.name"
                    class="hidden min-w-0 text-xxs truncate sm:inline text-n-slate-10"
                  >
                    {{ ticketInbox(ticket).name }}
                  </span>
                </div>
                <p
                  class="m-0 mt-1 text-sm leading-5 truncate text-n-slate-11"
                  :title="ticketSubject(ticket)"
                >
                  {{ ticketSubject(ticket) }}
                </p>
                <div class="flex flex-wrap gap-1 mt-1.5 empty:hidden">
                  <span
                    v-for="label in ticketLabels(ticket)"
                    :key="label"
                    class="px-1.5 py-0.5 rounded-md bg-n-alpha-2 text-xxs text-n-slate-10"
                  >
                    {{ labelName(label) }}
                  </span>
                  <span
                    v-if="ticketTrackingCode(ticket)"
                    class="px-1.5 py-0.5 rounded-md bg-n-alpha-2 text-xxs font-mono text-n-slate-10"
                    :title="ticketTrackingCode(ticket)"
                  >
                    {{ ticketTrackingCode(ticket) }}
                  </span>
                </div>
              </div>
            </div>

            <div
              class="flex flex-wrap items-center gap-1.5 ms-7 md:ms-0 md:justify-end"
              @click.stop
            >
              <select
                class="w-28 h-8 px-2 text-xs border-0 rounded-lg outline outline-1 outline-n-weak bg-n-alpha-black2 text-n-slate-12 hover:bg-n-alpha-1"
                :value="ticket.status"
                :aria-label="t('CHAT_LIST.TICKET_BOARD.COLUMNS.STATUS')"
                @change="onStatusChange(ticket, $event)"
              >
                <option
                  v-for="status in STATUS_OPTIONS"
                  :key="status"
                  :value="status"
                >
                  {{ statusLabel(status) }}
                </option>
              </select>
              <select
                class="w-28 h-8 px-2 text-xs border-0 rounded-lg outline outline-1 outline-n-weak bg-n-alpha-black2 text-n-slate-12 hover:bg-n-alpha-1"
                :value="ticket.priority || ''"
                :aria-label="t('CHAT_LIST.TICKET_BOARD.COLUMNS.PRIORITY')"
                @change="onPriorityChange(ticket, $event)"
              >
                <option
                  v-for="priority in PRIORITY_OPTIONS"
                  :key="priority || 'none'"
                  :value="priority"
                >
                  {{ priorityLabel(priority) }}
                </option>
              </select>
              <select
                class="w-40 h-8 px-2 text-xs border-0 rounded-lg outline outline-1 outline-n-weak bg-n-alpha-black2 text-n-slate-12 hover:bg-n-alpha-1"
                :value="ticketAssigneeId(ticket) || ''"
                :aria-label="t('CHAT_LIST.TICKET_BOARD.COLUMNS.RESPONSIBLE')"
                @change="onAgentChange(ticket, $event)"
              >
                <option value="">
                  {{ t('CHAT_LIST.TICKET_BOARD.UNASSIGNED') }}
                </option>
                <option
                  v-for="agent in routableAgents"
                  :key="agent.id"
                  :value="agent.id"
                >
                  {{ agent.name }}
                </option>
              </select>
            </div>
          </div>

          <div
            class="flex flex-wrap items-center gap-1.5 px-4 pb-3 ps-14 text-xxs"
            @click.stop
          >
            <span
              class="inline-flex items-center gap-1 px-2 py-1 font-medium rounded-md outline outline-1"
              :class="escalationBadgeClass(ticket)"
            >
              <Icon
                :icon="escalationIcon(ticket)"
                class="flex-shrink-0 size-3"
              />
              {{ escalationLabel(ticket) }}
            </span>
            <span
              v-if="ticketNeedsRouting(ticket)"
              class="inline-flex items-center gap-1 px-2 py-1 font-medium rounded-md bg-n-ruby-3 text-n-ruby-11"
            >
              <Icon icon="i-lucide-route" class="size-3" />
              {{ t('CHAT_LIST.TICKET_BOARD.ESCALATION.NEEDS_ROUTING') }}
            </span>
            <span
              class="inline-flex items-center px-2 py-1 font-medium rounded-md"
              :class="reviewBadgeClass(ticket, ticketIsResolutive(ticket))"
            >
              {{ resolutionReviewLabel(ticket) }}
            </span>
            <span
              class="inline-flex items-center px-2 py-1 font-medium rounded-md"
              :class="reviewBadgeClass(ticket, ticketHasEnded(ticket))"
            >
              {{ endedReviewLabel(ticket) }}
            </span>
            <select
              class="h-7 w-32 px-1.5 text-xxs border-0 rounded-md outline outline-1 outline-n-weak bg-n-alpha-black2 text-n-slate-11"
              :value="ticketTeamId(ticket) || ''"
              :aria-label="t('CHAT_LIST.TICKET_BOARD.COLUMNS.TEAM')"
              @change="onTeamChange(ticket, $event)"
            >
              <option value="">
                {{ t('CHAT_LIST.TICKET_BOARD.NO_TEAM') }}
              </option>
              <option v-for="team in teams" :key="team.id" :value="team.id">
                {{ team.name }}
              </option>
            </select>
            <TimeAgo
              class="inline-flex items-center text-n-slate-10"
              :conversation-id="ticket.id"
              :last-activity-timestamp="
                ticket.timestamp || ticket.last_activity_at
              "
              :created-at-timestamp="ticket.created_at"
            />
            <span class="flex-1" />
            <Button
              v-if="!ticketIsEscalated(ticket)"
              size="xs"
              color="amber"
              variant="ghost"
              icon="i-lucide-send"
              :label="t('CHAT_LIST.TICKET_BOARD.ESCALATION.ESCALATE')"
              @click.stop="onEscalationChange(ticket, true)"
            />
            <Button
              v-else
              size="xs"
              color="slate"
              variant="ghost"
              icon="i-lucide-shield-check"
              :label="t('CHAT_LIST.TICKET_BOARD.ESCALATION.MARK_NOT_ESCALATED')"
              @click.stop="onEscalationChange(ticket, false)"
            />
            <Button
              size="xs"
              color="slate"
              variant="ghost"
              icon="i-lucide-panel-right-open"
              :label="t('CHAT_LIST.TICKET_BOARD.OPEN')"
              @click.stop="emit('openTicket', ticket)"
            />
          </div>
        </li>
      </ul>
    </div>

    <div
      class="flex items-center justify-center flex-shrink-0 gap-3 px-4 py-3 border-t border-n-weak bg-n-surface-2"
    >
      <Button
        v-if="!showEndOfListMessage"
        size="sm"
        color="slate"
        variant="faded"
        icon="i-lucide-list-plus"
        :label="t('CHAT_LIST.LOAD_MORE_CONVERSATIONS')"
        :is-loading="isLoading"
        :disabled="isLoading"
        @click="emit('loadMore')"
      />
      <p v-else class="m-0 text-xs text-n-slate-11">
        {{ t('CHAT_LIST.EOF') }}
      </p>
    </div>
  </section>

  <Dialog
    ref="maintenanceDialogRef"
    type="alert"
    width="md"
    :title="
      maintenanceAction === 'purgeMemory'
        ? t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.MEMORY_DIALOG_TITLE')
        : t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONVERSATIONS_DIALOG_TITLE')
    "
    :description="
      maintenanceAction === 'purgeMemory'
        ? t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.MEMORY_DIALOG_DESCRIPTION')
        : t(
            'CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONVERSATIONS_DIALOG_DESCRIPTION'
          )
    "
    :confirm-button-label="t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONFIRM')"
    :is-loading="maintenanceLoading"
    :disable-confirm-button="maintenanceConfirmDisabled"
    @confirm="confirmMaintenance"
    @close="closeMaintenanceDialog"
  >
    <div v-if="maintenanceDialogOpen" class="flex flex-col gap-2">
      <p class="m-0 text-sm text-n-slate-11">
        {{
          t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.TYPE_TO_CONFIRM', {
            phrase: expectedMaintenanceConfirmation,
          })
        }}
      </p>
      <NextInput
        v-model="maintenanceConfirmation"
        :placeholder="expectedMaintenanceConfirmation"
        :aria-label="t('CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONFIRMATION_LABEL')"
      />
    </div>
  </Dialog>
</template>
