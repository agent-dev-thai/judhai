import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Link styles for page actions: 44px targets that wrap rather than overflow. */
export const primaryAction = cn(buttonVariants(), "min-h-11 h-auto rounded-full px-5 whitespace-normal");
export const secondaryAction = cn(
  buttonVariants({ variant: "outline" }),
  "min-h-11 h-auto rounded-full px-5 whitespace-normal",
);
export const textLink = "inline-flex min-h-11 items-center text-primary underline underline-offset-4";
