"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, fieldProps } from "@/components/ui/field";
import { FileDrop } from "@/components/ui/file-drop";
import { RadioGroup } from "@/components/ui/radio";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import { FILE_LIMITS } from "@/config/constants";

/** Choice controls, tag input and file drop for the /dev/ui preview. */
export function DevChoiceControls() {
  const [roles, setRoles] = React.useState<string[]>(["Product analyst", "Data analyst"]);
  const [mode, setMode] = React.useState("hybrid");

  return (
    <div className="grid max-w-xl gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2.5">
          <Checkbox id="demo-check" defaultChecked />
          <label htmlFor="demo-check" className="text-body-sm">
            Checkbox (checked)
          </label>
        </div>
        <div className="flex items-center gap-2.5">
          <Checkbox id="demo-check-off" />
          <label htmlFor="demo-check-off" className="text-body-sm">
            Checkbox
          </label>
        </div>
        <div className="flex items-center gap-2.5">
          <Checkbox id="demo-check-disabled" disabled defaultChecked />
          <label htmlFor="demo-check-disabled" className="text-body-sm text-fg-subtle">
            Checkbox (disabled)
          </label>
        </div>
        <div className="flex items-center gap-2.5">
          <Switch id="demo-switch" defaultChecked />
          <label htmlFor="demo-switch" className="text-body-sm">
            Switch (on)
          </label>
        </div>
        <div className="flex items-center gap-2.5">
          <Switch id="demo-switch-off" />
          <label htmlFor="demo-switch-off" className="text-body-sm">
            Switch
          </label>
        </div>
        <div className="flex items-center gap-2.5">
          <Switch id="demo-switch-disabled" disabled />
          <label htmlFor="demo-switch-disabled" className="text-body-sm text-fg-subtle">
            Switch (disabled)
          </label>
        </div>
      </div>

      <RadioGroup
        id="demo-radio"
        name="demo-radio"
        legend="Work mode"
        value={mode}
        onValueChange={setMode}
        hint="Arrow keys move between options."
        options={[
          { value: "remote", label: "Remote" },
          { value: "hybrid", label: "Hybrid", description: "Some days in the office." },
          { value: "onsite", label: "Onsite" },
          { value: "other", label: "Disabled option", disabled: true },
        ]}
      />
      <RadioGroup
        id="demo-radio-error"
        name="demo-radio-error"
        legend="Experience level"
        error="Choose an experience level."
        options={[
          { value: "entry", label: "Entry" },
          { value: "mid", label: "Mid" },
        ]}
      />

      <Field id="demo-tags" label="Target roles" hint="Press Enter or comma to add a role.">
        <TagInput
          {...fieldProps("demo-tags", { hint: "x" })}
          value={roles}
          onChange={setRoles}
          placeholder="Add a role"
        />
      </Field>

      <Field id="demo-file" label="Resume" hint="We read the text to build your profile.">
        <FileDrop
          id="demo-file"
          accept={FILE_LIMITS.resumeMimeTypes}
          typeLabel="PDF or DOCX"
          aria-describedby="demo-file-hint"
        />
      </Field>
      <FileDrop
        id="demo-file-error"
        accept={FILE_LIMITS.resumeMimeTypes}
        typeLabel="PDF or DOCX"
        error="This file could not be read. Paste the text instead."
      />
    </div>
  );
}

/** Dialog, drawer and menu for the /dev/ui preview. */
export function DevOverlays() {
  return (
    <div className="flex flex-wrap gap-3">
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">Open dialog</Button>
        </DialogTrigger>
        <DialogContent title="Delete account" description="This removes your data and files.">
          <p className="text-body-sm text-fg-muted">Type DELETE to confirm.</p>
          <div className="mt-6 flex justify-end gap-3">
            <DialogClose asChild>
              <Button variant="secondary">Cancel</Button>
            </DialogClose>
            <Button variant="destructive">Delete account</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Drawer>
        <DrawerTrigger asChild>
          <Button variant="secondary">Open drawer</Button>
        </DrawerTrigger>
        <DrawerContent title="Filters" description="Narrow the jobs feed.">
          <p className="text-body-sm text-fg-muted">Filter controls go here.</p>
        </DrawerContent>
      </Drawer>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary">Open menu</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Settings</DropdownMenuItem>
          <DropdownMenuItem>Log out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
