import { Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/public/container";

export default function Loading() {
  return (
    <Container className="pt-6">
      <div role="status" aria-label="Loading game" className="flex flex-col gap-6">
        <Skeleton className="h-4 w-60" />
        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_300px]">
          <div className="flex flex-col gap-6">
            <Skeleton className="aspect-video w-full rounded-lg" />
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
          <Skeleton className="h-48 w-full rounded-md" />
        </div>
      </div>
    </Container>
  );
}
