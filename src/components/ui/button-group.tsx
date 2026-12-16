import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const buttonGroupVariants = cva(
  "flex w-fit items-stretch *:focus-visible:relative *:focus-visible:z-10 [&>*]:rounded-none [&>*]:shadow-none [&>*:first-child]:rounded-l-md [&>*:last-child]:rounded-r-md [&>*:not(:first-child)]:border-l-0",
  {
    variants: {
      orientation: {
        horizontal: "flex-row",
        vertical:
          "flex-col [&>*:first-child]:rounded-t-md [&>*:last-child]:rounded-b-md [&>*:last-child]:rounded-r-none [&>*:not(:first-child)]:border-l-0 [&>*:not(:first-child)]:border-t-0",
      },
    },
    defaultVariants: {
      orientation: "horizontal",
    },
  },
);

function ButtonGroup({
  className,
  orientation,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof buttonGroupVariants>) {
  return (
    <div
      role="group"
      data-slot="button-group"
      data-orientation={orientation}
      className={cn(buttonGroupVariants({ orientation }), className)}
      {...props}
    />
  );
}

export { ButtonGroup, buttonGroupVariants };
