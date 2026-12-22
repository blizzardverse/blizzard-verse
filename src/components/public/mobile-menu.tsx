"use client";
import { useState } from "react";
import Link from "next/link";
import type { NavItemDTO } from "@/types/dto";
import { Drawer } from "@/components/ui/dialog";
import { IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { NavLinks } from "./nav-links";
import { SearchBox } from "./search-box";

/** Below lg: a menu button that opens an accessible drawer with search and navigation. */
export function MobileMenu({ items, brandName }: { items: NavItemDTO[]; brandName: string }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <IconButton icon="menu" label="Open menu" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} className="lg:hidden" />
      <Drawer open={open} onClose={close} title={brandName} side="right">
        <div className="flex flex-col gap-6">
          <SearchBox onNavigate={close} />
          <nav aria-label="Mobile">
            <NavLinks items={items} layout="column" onNavigate={close} />
          </nav>
          <Link href="/my" onClick={close} className="flex h-12 items-center gap-3 rounded-sm border border-line px-3 text-sm text-fg hover:bg-raised">
            <Icon name="user" size={18} className="text-muted" />
            My games
          </Link>
        </div>
      </Drawer>
    </>
  );
}
