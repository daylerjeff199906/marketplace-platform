import { Skeleton } from '@marketplace/ui';

export default function Loading() {
  return (
    <div
      className="mx-auto max-w-[1200px] space-y-4 px-4 py-12 sm:px-6"
      aria-busy="true"
      aria-label="Cargando"
    >
      <Skeleton className="h-12 w-2/3" />
      <Skeleton className="h-6 w-1/2" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
