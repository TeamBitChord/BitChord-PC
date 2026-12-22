import { tr } from '@/i18n';
import { PageHeader } from '@/components/PageHeader';
import { PrefetchLink } from '@/components/PrefetchLink';

export default function NotFoundPage() {
  return (
    <>
      <PageHeader title={tr("Page not found")} />
      <p className="mx-(--body-gutter) my-2 type-title-3 text-secondary">
        {tr("This page doesn’t exist.")} <PrefetchLink to="/home" className="text-key hover:underline">{tr("Go to Home")}</PrefetchLink>
      </p>
    </>
  );
}
