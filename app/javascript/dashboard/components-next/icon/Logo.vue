<script setup>
import { useAttrs } from 'vue';
import { useMapGetter } from 'dashboard/composables/store';

const attrs = useAttrs();
const globalConfig = useMapGetter('globalConfig/get');
</script>

<template>
  <img
    v-if="globalConfig.logoThumbnail"
    v-bind="attrs"
    :src="globalConfig.logoThumbnail"
  />
  <svg
    v-else
    v-once
    v-bind="attrs"
    width="16"
    height="16"
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
  >
    <rect width="64" height="64" rx="14" fill="#0B1418" />
    <path
      d="M32 12v28M32 40l-8 12h16z"
      fill="none"
      stroke="#E6FF28"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="2.6"
    />
    <path
      d="M22 24h20"
      fill="none"
      stroke="#E6FF28"
      stroke-linecap="round"
      stroke-width="2.6"
    />
    <rect x="34" y="34" width="26" height="26" rx="7" fill="#E6FF28" />
    <path
      d="M40 42l2.7 8 2.8-8 2.8 8 2.7-8"
      fill="none"
      stroke="#0B1418"
      stroke-linecap="round"
      stroke-linejoin="round"
      stroke-width="2.4"
    />
  </svg>
</template>
