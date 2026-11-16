import Image from "next/image"

export function OceanShell({ className = "" }: { className?: string }) {
  return (
    <Image
      src="/ocean-shell.webp"
      alt=""
      width={640}
      height={640}
      sizes="(max-width: 700px) 150px, 300px"
      className={"ocean-shell " + className}
    />
  )
}
