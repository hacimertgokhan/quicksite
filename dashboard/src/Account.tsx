import { useState, useEffect, type FormEvent } from "react";
import {
  ArrowRight,
  KeyRound,
  Copy,
  UserPlus,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogHeader,
  DialogDescription,
  DialogTitle,
  DialogContent,
} from "@/components/ui/dialog";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
} from "@/components/ui/field";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Orbit } from "./art";
import { api, inviteCode } from "./api";
export type User = {
  id: number;
  username: string;
  role: "Owner" | "Publisher" | "Viewer";
  configured: boolean;
};
type Member = User & { disabled: boolean; sites: number };
export function Login({ done }: { done: (u: User) => void }) {
  const [keyMode, keyLogin] = useState(false);
  const [invite, inviting] = useState(inviteCode);
  const [busy, wait] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    wait(true);
    try {
      const user = await api<User>(
        "login",
        {
          username: data.get("username"),
          password: data.get("password"),
          invite,
        },
        keyMode ? String(data.get("key")).trim() : undefined,
      );
      done(user);
    } catch (e) {
      toast.error(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <main className="gate">
      <div className="gate-art">
        <Orbit />
        <div className="coordinates">Quicksite / Network console</div>
      </div>
      <form onSubmit={submit}>
        <span className="brand">
          <img src="/mark.svg" width="29" alt="" />
          Quicksite
        </span>
        <h1>
          {invite
            ? "Accept your invitation"
            : keyMode
              ? "Owner setup"
              : "Welcome back"}
        </h1>
        <FieldGroup>
          {keyMode ? (
            <Field>
              <FieldLabel htmlFor="key">Access token</FieldLabel>
              <Input
                id="key"
                name="key"
                type="password"
                autoComplete="off"
                required
                placeholder="Enter your admin token"
              />
              <FieldDescription>
                Use QUICKSITE_TOKEN from .env. Set a password under Account
                after signing in.
              </FieldDescription>
            </Field>
          ) : (
            <>
              {!invite && (
                <Field>
                  <FieldLabel htmlFor="username">Username</FieldLabel>
                  <Input
                    id="username"
                    name="username"
                    required
                    autoComplete="username"
                    placeholder="owner"
                  />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="password">
                  {invite ? "Create a password" : "Password"}
                </FieldLabel>
                <Input
                  id="password"
                  name="password"
                  autoComplete={invite ? "new-password" : "current-password"}
                  type="password"
                  required
                  minLength={12}
                  placeholder={
                    invite ? "At least 12 characters" : "Enter your password"
                  }
                />
              </Field>
            </>
          )}
          <Button disabled={busy}>
            {invite ? "Join workspace" : keyMode ? "Continue" : "Sign in"}
            <ArrowRight data-icon="inline-end" />
          </Button>
          <Button
            variant="ghost"
            type="button"
            onClick={() => {
              keyLogin(!invite && !keyMode);
              inviting(null);
            }}
          >
            {invite || keyMode
              ? "Back to sign in"
              : "First time? Use setup token"}
          </Button>
        </FieldGroup>
      </form>
    </main>
  );
}
function Secret({
  value,
  title,
  clear,
}: {
  value: string;
  title: string;
  clear: () => void;
}) {
  return (
    <Dialog
      open={!!value}
      onOpenChange={(v) => {
        if (!v) clear();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Copy this privately before closing. It won’t be shown again.
          </DialogDescription>
        </DialogHeader>
        <Input
          readOnly
          value={value}
          aria-label={title}
          onFocus={(e) => e.target.select()}
        />
        <Button
          onClick={() =>
            navigator.clipboard
              .writeText(value)
              .then(() => toast.success("Copied"))
              .catch(() => toast.error("Select the text to copy manually"))
          }
        >
          <Copy data-icon="inline-start" />
          Copy
        </Button>
      </DialogContent>
    </Dialog>
  );
}
export function Team() {
  const [users, update] = useState<Member[]>([]),
    [secret, display] = useState(""),
    [role, choose] = useState("Publisher");
  const [pending, confirm] = useState<{
    tool: string;
    user: Member;
    next?: string;
  }>();
  const [busy, wait] = useState(false);
  useEffect(() => {
    api<Member[]>("users")
      .then(update)
      .catch((e) => toast.error(String(e)));
  }, []);
  async function action(tool: string, params: object) {
    wait(true);
    try {
      const result = await api<{ invite?: string }>(tool, params);
      confirm(undefined);
      if (result.invite) display(location.origin + "/#invite=" + result.invite);
      update(await api<Member[]>("users"));
    } catch (e) {
      toast.error(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <section>
      <h1>Team</h1>
      <p>
        Owners manage the workspace. Publishers manage their own sites. Viewers
        can inspect all sites and traffic without making changes.
      </p>
      <form
        className="rows row flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          void action("invite", {
            username: new FormData(form).get("name"),
            role,
          });
          form.reset();
        }}
      >
        <Field className="min-w-40 flex-1">
          <FieldLabel htmlFor="member">Username</FieldLabel>
          <Input
            name="name"
            id="member"
            required
            pattern="[a-zA-Z0-9._\-]{3,40}"
            placeholder="new-member"
          />
        </Field>
        <div className="flex gap-2 self-end flex-wrap">
          <Select value={role} onValueChange={choose}>
            <SelectTrigger aria-label="New member role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Publisher">Publisher</SelectItem>
              <SelectItem value="Viewer">Viewer</SelectItem>
            </SelectContent>
          </Select>
          <Button disabled={busy}>
            <UserPlus data-icon="inline-start" />
            Create invite
          </Button>
        </div>
      </form>
      <p>
        Send the username and single-use invitation link together. Links expire
        after 24 hours.
      </p>
      <div className="rows">
        {users.map((u) => (
          <div key={u.id} className="row flex-wrap">
            <div className="grow">
              <strong>{u.username}</strong>
              <small>
                {u.disabled
                  ? "Disabled"
                  : u.configured
                    ? "Active"
                    : u.id === 0
                      ? "Setup token"
                      : "Invited"}{" "}
                · {u.sites} sites
              </small>
            </div>
            <Badge variant="outline">{u.role}</Badge>
            {u.id !== 0 && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!u.configured || u.disabled}
                  onClick={() =>
                    confirm({
                      tool: "set_role",
                      user: u,
                      next: u.role === "Viewer" ? "Publisher" : "Viewer",
                    })
                  }
                >
                  Change role
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => confirm({ tool: "reset_invite", user: u })}
                >
                  Reset access
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    confirm({
                      tool: u.disabled ? "enable" : "disable",
                      user: u,
                    })
                  }
                >
                  {u.disabled ? "Enable" : "Disable"}
                </Button>
              </>
            )}
          </div>
        ))}
      </div>
      <Dialog open={!!pending} onOpenChange={(v) => !v && confirm(undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pending?.next
                ? "Change role to " + pending.next
                : pending?.tool === "reset_invite"
                  ? "Issue a new invitation"
                  : pending?.tool === "enable"
                    ? "Enable account"
                    : "Disable account"}
            </DialogTitle>
            <DialogDescription>
              This signs {pending?.user.username} out and revokes their personal
              MCP key and outstanding invitation.{" "}
              {pending?.tool === "reset_invite"
                ? "Their password will be removed and the account enabled."
                : ""}
            </DialogDescription>
          </DialogHeader>
          <Button
            disabled={busy}
            onClick={() =>
              pending &&
              action(pending.tool, { id: pending.user.id, role: pending.next })
            }
          >
            Confirm
          </Button>
        </DialogContent>
      </Dialog>
      <Secret
        value={secret}
        title="Invitation link"
        clear={() => display("")}
      />
    </section>
  );
}
export function Account({ user, exit }: { user: User; exit: () => void }) {
  return (
    <section>
      <h1>Account</h1>
      <p>
        {user.username} · {user.role}
      </p>
      <form
        className="rows p-6 max-w-xl"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api(
              "change_password",
              Object.fromEntries(new FormData(e.currentTarget)),
            );
            toast.success("Password saved. Sign in again.");
            exit();
          } catch (error) {
            toast.error(String(error));
          }
        }}
      >
        <FieldGroup>
          {user.configured && (
            <Field>
              <FieldLabel htmlFor="current">Current password</FieldLabel>
              <Input
                id="current"
                name="current"
                type="password"
                required
                autoComplete="current-password"
              />
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="new">New password</FieldLabel>
            <Input
              id="new"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
            />
            <FieldDescription>
              Use at least 12 characters. Saving signs you out everywhere and
              revokes your personal MCP key.
            </FieldDescription>
          </Field>
          <Button>
            <ShieldCheck data-icon="inline-start" />
            Set password
          </Button>
        </FieldGroup>
      </form>
    </section>
  );
}
export function AgentKey() {
  const [secret, display] = useState(""),
    [task, confirm] = useState("");
  return (
    <>
      <div className="flex gap-2 flex-wrap">
        <Button onClick={() => confirm("rotate_key")}>
          <KeyRound data-icon="inline-start" />
          Generate key
        </Button>
        <Button variant="outline" onClick={() => confirm("revoke_key")}>
          Revoke key
        </Button>
      </div>
      <Dialog open={!!task} onOpenChange={(v) => !v && confirm("")}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace personal MCP access?</DialogTitle>
            <DialogDescription>
              Your current key will stop working immediately. This affects only
              your own AI clients.
            </DialogDescription>
          </DialogHeader>
          <Button
            onClick={async () => {
              try {
                const r = await api<{ token?: string }>(task);
                confirm("");
                if (r.token) display(r.token);
                else toast.success("Key revoked");
              } catch (e) {
                toast.error(String(e));
              }
            }}
          >
            Confirm
          </Button>
        </DialogContent>
      </Dialog>
      <Secret
        title="Personal MCP key"
        value={secret}
        clear={() => display("")}
      />
    </>
  );
}
