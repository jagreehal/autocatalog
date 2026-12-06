/** @jsxImportSource react */
import { Badge } from '#ui/components/ui/badge.tsx';
import { Card, CardContent, CardHeader, CardTitle } from '#ui/components/ui/card.tsx';
import type {
  ChannelLink,
  ChannelRow,
  DeadLetterSource,
  ObservedDeadLetters,
} from '../../channels';

export interface ChannelPageProps {
  channel: ChannelRow;
  /** What runtime snapshots saw dead-lettered into this channel. */
  deadLettered?: ObservedDeadLetters | undefined;
}

const number = new Intl.NumberFormat('en-GB');

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Named({ link }: { link: ChannelLink }) {
  return link.href !== undefined ? (
    <a href={link.href} className="underline underline-offset-4" data-kind="channel">
      {link.id}
    </a>
  ) : (
    <code>{link.id}</code>
  );
}

function DeadLetterTargets({ to }: { to: Array<ChannelLink> }) {
  return (
    <p className="m-0">
      Messages this channel cannot deliver go to{' '}
      {to.map((link, index) => (
        <span key={link.id}>
          {index > 0 && ', '}
          <Named link={link} />
        </span>
      ))}
      .
    </p>
  );
}

/** "consumer, after 3 attempts" or "channel": what sends its dead letters here. */
const sourceNote = (source: DeadLetterSource) =>
  source.kind === 'channel'
    ? 'channel'
    : `consumer${source.maxAttempts === undefined ? '' : `, after ${source.maxAttempts} attempts`}`;

function DeadLetterSources({ from }: { from: Array<DeadLetterSource> }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0">This channel holds messages that could not be delivered from:</p>
      <ul className="m-0 list-disc pl-5">
        {from.map((source) => (
          <li key={`${source.kind}:${source.id}`}>
            {source.kind === 'channel' ? <Named link={source} /> : source.id}{' '}
            <span className="text-muted-foreground">{sourceNote(source)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Landed({ deadLettered }: { deadLettered: ObservedDeadLetters }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="m-0">
        Runtime snapshots saw <strong>{number.format(deadLettered.count)}</strong>{' '}
        {deadLettered.count === 1 ? 'delivery' : 'deliveries'} land here (latest snapshot{' '}
        {day.format(new Date(deadLettered.generatedAt))}).
      </p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {deadLettered.reasons.map((reason) => (
          <li key={reason.reason} className="flex items-baseline gap-2">
            <Badge variant="outline">{number.format(reason.count)}</Badge>
            <span>{reason.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeadLetters({ channel, deadLettered }: ChannelPageProps) {
  const to = channel.deadLettersTo ?? [];
  const from = channel.deadLettersFrom ?? [];

  if (to.length === 0 && from.length === 0 && !deadLettered) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          Dead letters
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          {to.length > 0 && <DeadLetterTargets to={to} />}
          {from.length > 0 && <DeadLetterSources from={from} />}
          {deadLettered && <Landed deadLettered={deadLettered} />}
        </div>
      </CardContent>
    </Card>
  );
}

export function ChannelPage({ channel, deadLettered }: ChannelPageProps) {
  return (
    <div className="not-content flex flex-col gap-6" data-wide>
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>
            Bindings
          </CardTitle>
        </CardHeader>
        <CardContent>
          {channel.bindings.length === 0 ? (
            <p className="m-0 text-muted-foreground">No services are bound to this channel yet.</p>
          ) : (
            <ul className="m-0 list-disc pl-5">
              {channel.bindings.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      <DeadLetters channel={channel} deadLettered={deadLettered} />
      <dl className="m-0 grid gap-2 text-sm">
        <div className="flex gap-4">
          <dt className="w-24 text-muted-foreground">Source</dt>
          <dd className="m-0">{channel.source}</dd>
        </div>
        {channel.system && (
          <div className="flex gap-4">
            <dt className="w-24 text-muted-foreground">System</dt>
            <dd className="m-0">{channel.system}</dd>
          </div>
        )}
        {channel.designHref && (
          <div className="flex gap-4">
            <dt className="w-24 text-muted-foreground">Design</dt>
            <dd className="m-0">
              <a href={channel.designHref} className="underline underline-offset-4">
                Open design
              </a>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

export default ChannelPage;
