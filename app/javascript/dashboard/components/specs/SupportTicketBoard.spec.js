import { ref } from 'vue';
import { mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SupportTicketBoard from '../SupportTicketBoard.vue';

const testState = vi.hoisted(() => ({
  currentRole: 'administrator',
  useAlert: vi.fn(),
  purgeConversations: vi.fn(),
  syncFaqs: vi.fn(),
  unansweredQuestions: vi.fn(),
}));

vi.mock('dashboard/api/supportMaintenance', () => ({
  default: {
    syncFaqs: (...args) => testState.syncFaqs(...args),
    purgeMemory: vi.fn(),
    purgeConversations: (...args) => testState.purgeConversations(...args),
    unansweredQuestions: (...args) => testState.unansweredQuestions(...args),
  },
}));

vi.mock('dashboard/composables', () => ({
  useAlert: (...args) => testState.useAlert(...args),
}));

vi.mock('dashboard/composables/useAdmin', () => ({
  useAdmin: () => ({
    isAdmin: ref(testState.currentRole === 'administrator'),
  }),
}));

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: { accountId: '2' } }),
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key, values = {}) => {
      const copy = String(key);
      return Object.entries(values).reduce((text, [name, value]) => {
        const replacement = value === undefined ? '' : String(value);
        return text.replaceAll(`{${name}}`, replacement);
      }, copy);
    },
  }),
}));

vi.mock('dashboard/components-next/dialog/Dialog.vue', () => ({
  default: {
    name: 'DialogStub',
    methods: {
      open() {},
      close() {},
    },
    template: '<div data-testid="dialog"><slot /></div>',
  },
}));

vi.mock('dashboard/components-next/input/Input.vue', () => ({
  default: {
    emits: ['update:modelValue'],
    template:
      '<input @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
}));

const mountBoard = () =>
  mount(SupportTicketBoard, {
    global: {
      stubs: {
        Button: {
          props: ['label', 'disabled', 'isLoading'],
          emits: ['click'],
          template:
            '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>',
        },
        Checkbox: {
          props: ['modelValue', 'indeterminate', 'disabled'],
          emits: ['change'],
          template:
            '<input type="checkbox" :checked="modelValue" @change="$emit(\'change\', $event)" />',
        },
        Icon: true,
        NextInput: {
          inheritAttrs: false,
          props: ['modelValue', 'type', 'placeholder'],
          emits: ['update:modelValue'],
          template:
            '<input :type="type" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
        },
        Spinner: true,
        TimeAgo: true,
      },
    },
  });

describe('SupportTicketBoard maintenance actions', () => {
  beforeEach(() => {
    testState.currentRole = 'administrator';
    vi.clearAllMocks();
  });

  it('hides maintenance actions from non-admin users', () => {
    testState.currentRole = 'agent';
    const wrapper = mountBoard();

    expect(wrapper.text()).not.toContain(
      'CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_FAQS'
    );
  });

  it('keeps destructive confirmation disabled until the phrase is exact', async () => {
    const wrapper = mountBoard();
    await wrapper
      .findAll('button')
      .find(button =>
        button
          .text()
          .includes('CHAT_LIST.TICKET_BOARD.MAINTENANCE.PURGE_MEMORY')
      )
      .trigger('click');

    expect(wrapper.vm.maintenanceConfirmDisabled).toBe(true);
  });

  it('reports FAQ synchronization as queued', async () => {
    testState.syncFaqs.mockResolvedValue({ status: 202 });
    const wrapper = mountBoard();

    await wrapper
      .findAll('button')
      .find(button =>
        button.text().includes('CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_FAQS')
      )
      .trigger('click');
    await wrapper.vm.$nextTick();

    expect(testState.syncFaqs).toHaveBeenCalled();
    expect(testState.useAlert).toHaveBeenCalledWith(
      'CHAT_LIST.TICKET_BOARD.MAINTENANCE.SYNC_QUEUED'
    );
  });

  it('lists unanswered questions for FAQ review', async () => {
    testState.unansweredQuestions.mockResolvedValue({
      data: {
        questions: [
          { key: 'abc', question: 'como recargo mi billetera', count: 3 },
        ],
      },
    });
    const wrapper = mountBoard();

    await wrapper
      .findAll('button')
      .find(button =>
        button.text().includes('CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED')
      )
      .trigger('click');
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('como recargo mi billetera');
    expect(wrapper.text()).toContain(
      'CHAT_LIST.TICKET_BOARD.MAINTENANCE.UNANSWERED_COUNT'
    );
  });

  it('reports conversation deletion as queued', async () => {
    testState.purgeConversations.mockResolvedValue({ status: 202 });
    const wrapper = mountBoard();
    wrapper.vm.maintenanceAction = 'purgeConversations';
    wrapper.vm.maintenanceDialogOpen = true;
    wrapper.vm.maintenanceConfirmation = 'BORRAR CONVERSACIONES 2';
    await wrapper.vm.$nextTick();

    expect(wrapper.vm.maintenanceConfirmDisabled).toBe(false);
    const dialog = wrapper.findComponent({ name: 'DialogStub' });
    await dialog.vm.$emit('confirm');
    await wrapper.vm.$nextTick();

    expect(testState.purgeConversations).toHaveBeenCalledWith(
      'BORRAR CONVERSACIONES 2'
    );
    expect(testState.useAlert).toHaveBeenCalledWith(
      'CHAT_LIST.TICKET_BOARD.MAINTENANCE.CONVERSATIONS_QUEUED'
    );
    expect(wrapper.emitted('refresh')).toHaveLength(1);
  });
});

const tickets = [
  {
    id: 101,
    display_id: 41,
    status: 'open',
    priority: 'normal',
    inbox_id: 3,
    custom_attributes: {},
    messages: [],
    meta: { sender: { name: 'Ana' }, assignee: null, team: null },
  },
  {
    id: 102,
    display_id: 42,
    status: 'pending',
    priority: 'high',
    inbox_id: 3,
    custom_attributes: {},
    messages: [],
    meta: { sender: { name: 'Luis' }, assignee: null, team: null },
  },
];

describe('SupportTicketBoard ticket selection', () => {
  beforeEach(() => {
    testState.currentRole = 'administrator';
    vi.clearAllMocks();
  });

  it('shows bulk actions for selected visible tickets', async () => {
    const wrapper = mountBoard();
    await wrapper.setProps({ tickets, selectedTicketIds: [102] });

    expect(
      wrapper
        .findAll('button')
        .some(button =>
          button.text().includes('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.CLOSE')
        )
    ).toBe(true);
    expect(
      wrapper.findAll('ul input[type="checkbox"]')[0].element.checked
    ).toBe(true);
  });

  it('filters the board through the secondary filter without changing ticket data', async () => {
    const wrapper = mountBoard();
    await wrapper.setProps({
      tickets: [
        {
          ...tickets[0],
          custom_attributes: { support_escalated: true },
        },
        tickets[1],
      ],
    });

    await wrapper.find('select:not([aria-label])').setValue('escalated');

    expect(wrapper.findAll('ul > li')).toHaveLength(1);
    expect(wrapper.text()).toContain('Ana');
    expect(wrapper.text()).not.toContain('Luis');
  });

  it('selects all visible tickets and clears the selection from the toolbar', async () => {
    const wrapper = mountBoard();
    await wrapper.setProps({ tickets, selectedTicketIds: [102, 101] });

    const clearButton = wrapper
      .findAll('button')
      .find(button =>
        button.text().includes('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.CLEAR')
      );
    await clearButton.trigger('click');

    expect(wrapper.emitted('update:selectedTicketIds').at(-1)[0]).toEqual([]);
  });

  it('emits the selected tickets for bulk close and escalation', async () => {
    const wrapper = mountBoard();
    await wrapper.setProps({ tickets, selectedTicketIds: [101, 102] });

    await wrapper
      .findAll('button')
      .find(button =>
        button.text().includes('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.CLOSE')
      )
      .trigger('click');
    await wrapper
      .findAll('button')
      .find(button =>
        button.text().includes('CHAT_LIST.TICKET_BOARD.BULK_SELECTION.ESCALATE')
      )
      .trigger('click');

    expect(
      wrapper.emitted('bulkCloseTickets')[0][0].map(ticket => ticket.id)
    ).toEqual([102, 101]);
    expect(
      wrapper.emitted('bulkEscalateTickets')[0][0].map(ticket => ticket.id)
    ).toEqual([102, 101]);
  });
});
