<script setup>
defineProps({
  url: { type: String, default: '' },
  readableTime: { type: String, default: '' },
  autoplay: { type: Boolean, default: false },
  muted: { type: Boolean, default: false },
});

const emit = defineEmits(['error']);

const onVideoError = () => {
  emit('error');
};
</script>

<template>
  <div class="relative block max-w-full">
    <video
      class="w-full max-w-[250px] h-auto"
      :src="url"
      :autoplay="autoplay"
      :muted="autoplay || muted"
      playsinline
      controls
      @error="onVideoError"
    />
    <span
      class="absolute text-xs text-white dark:text-white right-3 bottom-1 whitespace-nowrap"
    >
      {{ readableTime }}
    </span>
  </div>
</template>
