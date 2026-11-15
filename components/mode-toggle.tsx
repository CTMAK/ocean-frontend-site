"use client"

import * as React from "react"
import { Moon, Settings, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu"

export function ModeToggle({ sidebar = false }: { sidebar?: boolean }) {
  const { setTheme } = useTheme()

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {sidebar ? (
          <button type="button" className="ocean-sidebar-action">
            <Settings size={17} aria-hidden="true" /> Настройки
          </button>
        ) : (
          <Button variant="outline" size="icon">
            <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            <span className="sr-only">Оформление</span>
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={sidebar ? "start" : "end"}>
        <DropdownMenuItem
          onClick={() => setTheme("light")}
          className="hover:bg-neutral-200 dark:hover:bg-neutral-800"
        >
          Светлая
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("dark")}
          className="hover:bg-neutral-200 dark:hover:bg-neutral-800"
        >
          Тёмная
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setTheme("system")}
          className="hover:bg-neutral-200 dark:hover:bg-neutral-800"
        >
          Системная
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
