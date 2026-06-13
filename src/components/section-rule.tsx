/** Editorial section header: small-caps label between hairlines. */
export function SectionRule({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="h-px flex-1 bg-border" />
      <h2 className="text-[11px] font-semibold tracking-[0.25em] text-muted-foreground uppercase">
        {label}
      </h2>
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}
