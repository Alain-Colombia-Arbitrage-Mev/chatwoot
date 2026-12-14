<script setup>
import { ref, computed } from 'vue';
import BaseBubble from './Base.vue';
import Icon from 'next/icon/Icon.vue';
import { useSnakeCase } from 'dashboard/composables/useTransformKeys';
import { useMessageContext } from '../provider.js';
import GalleryView from 'dashboard/components/widgets/conversation/components/GalleryView.vue';
import { ATTACHMENT_TYPES } from '../constants';

const emit = defineEmits(['error']);
const hasError = ref(false);
const showGallery = ref(false);
const { filteredCurrentChatAttachments, attachments, contentAttributes } =
  useMessageContext();

const handleError = () => {
  hasError.value = true;
  emit('error');
};

const attachment = computed(() => {
  return attachments.value[0];
});

const isReel = computed(() => {
  return attachment.value.fileType === ATTACHMENT_TYPES.IG_REEL;
});

const shouldAutoplay = computed(() =>
  Boolean(
    contentAttributes.value?.autoplayVideo ||
    contentAttributes.value?.autoplay_video
  )
);

const videoTitle = computed(
  () =>
    contentAttributes.value?.videoTitle ||
    contentAttributes.value?.video_title ||
    ''
);

const videoHint = computed(
  () =>
    contentAttributes.value?.videoHint ||
    contentAttributes.value?.video_hint ||
    ''
);
</script>

<template>
  <BaseBubble
    class="overflow-hidden p-3"
    data-bubble-name="video"
    @click="showGallery = true"
  >
    <p v-if="videoTitle" class="mb-1 text-sm font-semibold">
      {{ videoTitle }}
    </p>
    <p v-if="videoHint" class="mb-2 text-xs text-n-slate-11">
      {{ videoHint }}
    </p>
    <div class="relative group rounded-lg overflow-hidden">
      <div
        v-if="isReel"
        class="absolute p-2 flex items-start justify-end right-0 pointer-events-none"
      >
        <Icon icon="i-lucide-instagram" class="text-white shadow-lg" />
      </div>
      <video
        controls
        :autoplay="shouldAutoplay"
        :muted="shouldAutoplay"
        playsinline
        class="rounded-lg skip-context-menu max-h-[min(24rem,40vh)] w-auto"
        :src="attachment.dataUrl"
        :class="{
          'max-w-48': isReel,
          'max-w-full': !isReel,
        }"
        @click.stop
        @error="handleError"
      />
    </div>
  </BaseBubble>
  <GalleryView
    v-if="showGallery"
    v-model:show="showGallery"
    :attachment="useSnakeCase(attachment)"
    :all-attachments="filteredCurrentChatAttachments"
    @error="onError"
    @close="() => (showGallery = false)"
  />
</template>
