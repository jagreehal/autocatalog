/** @jsxImportSource react */
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ChannelPage } from './ChannelPage';
import { deadLetterChannel, designChannel, observedChannel } from './fixtures';

const meta = {
  title: 'Pages/ChannelPage',
  component: ChannelPage,
  parameters: { layout: 'fullscreen' },
  args: { channel: observedChannel },
} satisfies Meta<typeof ChannelPage>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Observed: Story = {};

/** Drawn in a design and not running yet: nothing is bound to it. */
export const FromDesign: Story = { args: { channel: designChannel } };

/** Where undeliverable messages land, with what the runtime saw arrive. */
export const DeadLetter: Story = {
  args: {
    channel: deadLetterChannel,
    deadLettered: {
      count: 1284,
      reasons: [
        { reason: 'ledger account locked', count: 1201 },
        { reason: 'schema validation failed', count: 83 },
      ],
      generatedAt: '2026-12-01T09:00:00Z',
    },
  },
};
