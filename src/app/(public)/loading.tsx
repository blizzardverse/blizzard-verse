import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Container } from "@/components/public/container";

export default function Loading() {
  return (
    <Container className="pt-12" >
      <div role="status" aria-label="Loading" className="flex flex-col gap-10">
        <Skeleton className="h-12 w-72 max-w-full" />
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </div>
    </Container>
  );
}
