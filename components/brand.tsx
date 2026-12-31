import Image from "next/image"
export function Brand() {
  return (
    <div className="inline-flex items-center gap-2 text-foreground">
      <Image src="/icon.svg" alt="" width={29} height={29} unoptimized />
      <span className="font-display text-[1.375rem] leading-none font-semibold tracking-[-0.035em]">
        Tarnfield
      </span>
    </div>
  )
}
