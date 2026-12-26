import { useTheme } from "./ThemeProvider";
import { groupIcon } from "./groupIcon";
import { useState } from "react";
import { View, ActivityIndicator, Pressable } from "react-native";
import { Home, UserPlus, Mail, Plus, Check, Link2 } from "lucide-react-native";
import { BuddyFace, NomiFace } from "./Art";
import { api } from "./api";
import { inviteToken } from "./logic";
import { useResource } from "./hooks";
import type { Group, Person, Invitation, User } from "./models";
import {
  Btn,
  Entry,
  ErrorText,
  Field,
  Hint,
  Toggle,
  Pick,
  Sheet,
  T,
  Tag,
  errorText,
} from "./ui";
export type Panel =
  | "groups"
  | "info"
  | "house"
  | "create"
  | "members"
  | "invite"
  | "rename"
  | "delete"
  | "leave";
const titles = {
  groups: "Your groups",
  info: "Group details",
  house: "New household",
  create: "New group",
  members: "Add members",
  invite: "Join a group",
  rename: "Edit name",
  delete: "Delete group",
  leave: "Leave group",
};
type Props = {
  groups: Group[];
  group?: Group;
  members: Person[];
  user: User;
  panel: Panel;
  invitation?: string;
  close: () => void;
  open: (p: Panel) => void;
  select: (id?: number) => void;
  refresh: () => void;
};
export function GroupPanel(p: Props) {
  const { c, s } = useTheme();

  const { groups, group: g, members, user, open, close, select, panel } = p;
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [name, setName] = useState(panel === "rename" ? (g?.name ?? "") : ""),
    [owner, setOwner] = useState<number>();
  const main = groups.find((i) => i.is_default);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const others = members.filter((m) => m.user_id !== user.id);
  const transfer = g?.role === "owner" && others.length > 0;
  const finish = () => {
    p.refresh();
    close();
  };
  return (
    <Sheet
      title={
        panel === "delete" && g?.is_default ? "Delete household" : titles[panel]
      }
      close={() => {
        if (!busy) close();
      }}
    >
      {panel === "groups" && (
        <>
          {groups.map((i) => {
            const Icon = groupIcon(i);
            return (
              <Pressable
                key={i.id}
                accessibilityRole="button"
                style={[
                  s.row,
                  {
                    backgroundColor: i.id === g?.id ? c.tint : c.surface,
                    borderRadius: 18,
                    padding: 15,
                  },
                ]}
                onPress={() => select(i.id)}
              >
                <Icon color={c.blue} size={22} />
                <View style={s.fill}>
                  <T bold size={17}>
                    {i.name}
                  </T>
                  <Hint>
                    {i.is_default ? "Household" : "Private group"} ·{" "}
                    {i.member_count + 1} members
                  </Hint>
                </View>
                {i.id === g?.id && <Check color={c.blue} size={20} />}
              </Pressable>
            );
          })}
          {!main && (
            <Btn icon={Home} onPress={() => open("house")}>
              Create household
            </Btn>
          )}
          <Btn icon={Plus} tone="soft" onPress={() => open("create")}>
            Create group
          </Btn>
          <Btn icon={Link2} tone="plain" onPress={() => open("invite")}>
            Join with invitation
          </Btn>
        </>
      )}
      {panel === "info" && g && (
        <>
          <View style={s.card}>
            <Tag>{g.is_default ? "Household" : "Private group"}</Tag>
            <T size={23} display>
              {g.name}
            </T>
            {g.role !== "member" && (
              <Btn icon={UserPlus} onPress={() => open("members")}>
                Add members
              </Btn>
            )}
            <Entry
              start={<NomiFace size={40} />}
              label="Nomi"
              caption="Grocery assistant"
            />
            {members.map((m) => (
              <Entry
                key={m.user_id}
                start={<BuddyFace config={m.buddy_config} />}
                label={m.name + (m.user_id === user.id ? " (you)" : "")}
                caption={m.email}
                end={m.role !== "member" && <Hint>{m.role}</Hint>}
              />
            ))}
          </View>
          {g.role === "owner" && (
            <Btn tone="soft" onPress={() => open("rename")}>
              Edit name
            </Btn>
          )}
          <Btn
            tone="plain"
            disabled={!members.length}
            onPress={() => open("leave")}
          >
            Leave group
          </Btn>
          {g.role === "owner" && (
            <Btn tone="danger" onPress={() => open("delete")}>
              {g.is_default ? "Delete household" : "Delete group"}
            </Btn>
          )}
        </>
      )}
      {panel === "house" && <House run={run} busy={busy} select={select} />}
      {(panel === "create" || panel === "members") && (
        <Members {...p} busy={busy} run={run} />
      )}
      {panel === "invite" && <Join {...p} busy={busy} run={run} />}
      {panel === "rename" && g && (
        <>
          <Field
            label="Name"
            value={name}
            maxLength={100}
            onChangeText={setName}
          />
          <Btn
            busy={busy}
            disabled={name.trim().length < 2}
            onPress={() =>
              run(async () => {
                await api("groups/" + g.id, { name }, "PATCH");
                finish();
              })
            }
          >
            Save name
          </Btn>
        </>
      )}
      {panel === "leave" && g && (
        <>
          <T>
            {transfer
              ? "Choose the next owner before you leave " + g.name + "."
              : !others.length
                ? "Leaving will delete this group because you’re its last member."
                : "You’ll need an invitation to rejoin " + g.name + "."}
          </T>
          {transfer &&
            others.map((m) => (
              <Pick
                key={m.user_id}
                label={m.name + " · " + m.email}
                active={m.user_id === owner}
                onPress={() => setOwner(m.user_id)}
              />
            ))}
          <Btn
            busy={busy}
            tone="danger"
            disabled={transfer && !owner}
            onPress={() =>
              run(async () => {
                await api("groups/" + g.id + "/leave", { new_owner_id: owner });
                select(groups.find((i) => i.id !== g.id)?.id);
              })
            }
          >
            {transfer ? "Transfer and leave" : "Leave group"}
          </Btn>
        </>
      )}
      {panel === "delete" && g && (
        <>
          <T>
            Everyone will lose access to {g.name}. This action is permanent.
          </T>
          <Field
            label="Type DELETE to confirm"
            autoCapitalize="characters"
            value={name}
            onChangeText={setName}
          />
          <Btn
            tone="danger"
            busy={busy}
            disabled={name !== "DELETE"}
            onPress={() =>
              run(async () => {
                await api("groups/" + g.id, undefined, "DELETE");
                select(groups.find((i) => i.id !== g.id)?.id);
              })
            }
          >
            {g.is_default ? "Delete household" : "Delete group"}
          </Btn>
        </>
      )}
      <ErrorText message={error} />
    </Sheet>
  );
}
type Task = { busy: boolean; run: (fn: () => Promise<void>) => void };
function House({ run, busy, select }: Task & { select: Props["select"] }) {
  const [form, set] = useState({
    address_line_1: "",
    address_line_2: "",
    city: "",
    state: "",
    zip_code: "",
    country: "US",
  });
  const labels = {
    address_line_1: "Street address",
    address_line_2: "Apartment or unit (optional)",
    city: "City",
    state: "State or province",
    zip_code: "ZIP or postal code",
    country: "Country code (US, IN, …)",
  };
  return (
    <>
      <Hint>Your household and its main group share the same members.</Hint>
      {(Object.keys(form) as (keyof typeof form)[]).map((k) => (
        <Field
          key={k}
          label={labels[k]}
          value={form[k]}
          maxLength={k === "country" ? 2 : 255}
          onChangeText={(v) =>
            set({ ...form, [k]: k === "country" ? v.toUpperCase() : v })
          }
        />
      ))}
      <Btn
        busy={busy}
        onPress={() =>
          run(async () => {
            const data = await api<{ defaultGroup: Group }>("households", form);
            select(data.defaultGroup.id);
          })
        }
      >
        Create household
      </Btn>
    </>
  );
}
function Members({
  panel,
  groups,
  group,
  members,
  select,
  busy,
  run,
  refresh,
  open,
}: Props & Task) {
  const { s } = useTheme();

  const create = panel === "create";
  const [name, setName] = useState(""),
    [mail, setMail] = useState(""),
    [query, search] = useState(""),
    [byMail, mode] = useState(false),
    [selected, choose] = useState<number[]>([]),
    [include, toggle] = useState(false),
    [extra, add] = useState<number[]>([]),
    [created, setCreated] = useState<Group>(),
    [sent, setSent] = useState("");
  const { data, error, loading } = useResource<{
    members: (User & { main_household_member: boolean })[];
  }>("groups/available-members");
  const available =
    data?.members.filter(
      (u) => create || !members.some((m) => m.user_id === u.id),
    ) ?? [];
  const main = groups.find((g) => g.is_default);
  const target = main?.household_id ?? group?.household_id ?? null;
  const siblings = groups.filter(
    (g) =>
      g.id !== group?.id &&
      !g.is_default &&
      (g.role === "owner" || g.role === "admin"),
  );
  const home = !create && group?.is_default;
  const mainOption =
    !home &&
    (main?.role === "owner" || main?.role === "admin") &&
    (byMail ||
      available.some(
        (m) => selected.includes(m.id) && !m.main_household_member,
      ));
  const match = query.trim().toLowerCase();
  const filtered = available.filter((m) =>
    (m.name + " " + m.email).toLowerCase().includes(match),
  );
  const flip = (list: number[], id: number) =>
    list.includes(id) ? list.filter((n) => n !== id) : [...list, id];
  async function submit() {
    let g = created ?? group;
    if (create && !created) {
      g = (
        await api<{ group: Group }>("groups", {
          name,
          household_id: target,
          member_ids: byMail ? [] : selected,
          include_main_household: !byMail && mainOption && include,
        })
      ).group;
      setCreated(g);
    }
    if (!g) return;
    if (byMail) {
      await api("groups/" + g.id + "/invitations", {
        email: mail.trim(),
        includeOtherGroups: !!home && siblings.length > 0 && include,
        includeHomeCircle: mainOption && include,
      });
      setSent("Invitation sent to " + mail.trim());
      return;
    }
    if (!create)
      await api("groups/" + g.id + "/members", {
        member_ids: selected,
        include_main_household: mainOption && include,
        additional_group_ids: extra,
      });
    if (create) select(g.id);
    else {
      refresh();
      open("info");
    }
  }
  if (sent)
    return (
      <>
        <T>{sent}</T>
        <Btn onPress={() => select(created?.id ?? group?.id)}>Done</Btn>
      </>
    );
  return (
    <>
      {create && !created && (
        <Field
          label="Group name"
          placeholder="Birthday dinner"
          maxLength={100}
          value={name}
          onChangeText={setName}
        />
      )}
      {created ? (
        <Hint>
          {created.name} was created. You can retry the invitation here.
        </Hint>
      ) : (
        <View style={s.wrap}>
          {["People", "Email"].map((label, i) => (
            <Pick
              key={label}
              label={label}
              active={byMail === !!i}
              onPress={() => {
                mode(!!i);
                toggle(false);
                add([]);
              }}
            />
          ))}
        </View>
      )}
      {byMail ? (
        <Field
          label="Invite by email"
          value={mail}
          keyboardType="email-address"
          autoCapitalize="none"
          onChangeText={setMail}
        />
      ) : (
        <>
          <ErrorText message={error} />
          {loading ? (
            <ActivityIndicator />
          ) : (
            !available.length && (
              <Hint>No other contacts yet. Invite someone by email.</Hint>
            )
          )}
          {available.length > 0 && (
            <Field
              label="Find people"
              placeholder="Name or email"
              value={query}
              onChangeText={search}
            />
          )}
          {!!available.length && !filtered.length && (
            <Hint>No matching contacts</Hint>
          )}
          {filtered.map((u) => (
            <Toggle
              key={u.id}
              label={u.name + " · " + u.email}
              value={selected.includes(u.id)}
              onChange={() => choose(flip(selected, u.id))}
            />
          ))}
        </>
      )}
      {mainOption && (
        <Toggle
          label="Also join the main household"
          value={include}
          onChange={toggle}
        />
      )}
      {home &&
        siblings.length > 0 &&
        (byMail ? (
          <Toggle
            label="Include all other groups you manage"
            value={include}
            onChange={toggle}
          />
        ) : (
          siblings.map((g) => (
            <Toggle
              key={g.id}
              label={"Also join " + g.name}
              value={extra.includes(g.id)}
              onChange={() => add(flip(extra, g.id))}
            />
          ))
        ))}
      <Btn
        busy={busy}
        disabled={
          (create && name.trim().length < 2) ||
          (byMail ? !mail.trim() : !create && !selected.length)
        }
        icon={byMail ? Mail : Plus}
        onPress={() => run(submit)}
      >
        {byMail
          ? create && !created
            ? "Create & invite"
            : "Send invitation"
          : create
            ? "Create group"
            : "Add members"}
      </Btn>
    </>
  );
}
function Join({ invitation, run, busy, select, user }: Props & Task) {
  const { s } = useTheme();

  const [url, setUrl] = useState(invitation ?? ""),
    [preview, set] = useState<Invitation>();
  const token = inviteToken(url);
  return (
    <>
      <Field
        label="Invitation link"
        autoCapitalize="none"
        placeholder="https://shopwithnomi.com/invite/…"
        value={url}
        onChangeText={(v) => {
          setUrl(v);
          set(undefined);
        }}
        editable={!busy}
      />
      {preview ? (
        <View style={s.card}>
          <T bold>{preview.inviterName} invited you</T>
          <T>{preview.groups.map((g) => g.name).join(", ")}</T>
          <Hint>For {preview.invitedEmail}</Hint>
          {preview.invitedEmail.toLowerCase() === user.email.toLowerCase() ? (
            <Btn
              busy={busy}
              onPress={() =>
                run(async () =>
                  select(
                    (
                      await api<{ groupId: number }>(
                        "invitations/" + token + "/accept",
                        {},
                      )
                    ).groupId,
                  ),
                )
              }
            >
              Accept invitation
            </Btn>
          ) : (
            <Hint>Sign in with your invited email to join.</Hint>
          )}
        </View>
      ) : (
        <Btn
          busy={busy}
          onPress={() =>
            run(async () => {
              if (!token) throw Error("Paste the full Nomi invitation link.");
              set(await api<Invitation>("invitations/" + token));
            })
          }
        >
          Review invitation
        </Btn>
      )}
    </>
  );
}
