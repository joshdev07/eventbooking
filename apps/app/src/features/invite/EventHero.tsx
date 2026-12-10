import type { InviteDto } from '@/api/types';
import { Hero, HeroText, MetaLine } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDayRange, fullName } from '@/lib/format';

/** Event header on the invitation page: name, dates, place, personal greeting. */
export function EventHero({ invite }: { invite: InviteDto }) {
  const { t, locale } = useI18n();
  const name = invite.guest.first_name ?? fullName(invite.guest);
  return (
    <Hero>
      <HeroText variant="overline">{t('invite.badge')}</HeroText>
      <HeroText variant="title">{invite.event.name}</HeroText>
      {invite.days.length > 0 ? <MetaLine icon="calendar" onHero>{formatDayRange(invite.days.map((d) => d.day), locale)}</MetaLine> : null}
      {invite.event.location_text ? <MetaLine icon="pin" onHero>{invite.event.location_text}</MetaLine> : null}
      <HeroText>{name ? t('invite.hello', { name }) : t('invite.helloNoName')}</HeroText>
    </Hero>
  );
}
