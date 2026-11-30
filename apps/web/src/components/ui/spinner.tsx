import { cn } from "cn"
import { Loader2Icon } from "lucide-react"

/**
 * Decorative unless labelled: next to visible status text it is hidden from assistive technology,
 * so the status is read once in the page's language. Pass a localized `aria-label` to make it the status.
 */
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  const labelled = props["aria-label"] !== undefined
  return (
    <Loader2Icon
      data-slot="spinner"
      role={labelled ? "status" : undefined}
      aria-hidden={labelled ? undefined : true}
      className={cn("size-4 animate-spin motion-reduce:animate-none", className)}
      {...props}
    />
  )
}

export { Spinner }
