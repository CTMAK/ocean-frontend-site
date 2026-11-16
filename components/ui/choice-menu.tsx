"use client"

import { ChevronDown } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"

export type Choice = { value: string; label: string; disabled?: boolean }

export function ChoiceMenu({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
  placeholder = "Выбрать",
  className = ""
}: {
  id?: string
  label: string
  value: string
  options: readonly Choice[]
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}) {
  const selected = options.find(option => option.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          id={id}
          aria-label={label}
          data-value={value}
          className={"ocean-choice " + className}
          disabled={disabled || !options.length}
          title={selected?.label || placeholder}
        >
          <span className="ocean-truncate">
            {selected?.label || placeholder}
          </span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        sideOffset={3}
        className="ocean-choice-menu"
      >
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={onChange}
          aria-label={label}
        >
          {options.map(option => (
            <DropdownMenuRadioItem
              key={option.value}
              value={option.value}
              disabled={option.disabled}
              textValue={option.label}
            >
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
