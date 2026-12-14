"use client";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Loader,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import {
  ArrowLeftIcon,
  ArrowClockwiseIcon,
  CaretRightIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react";
import { GREEN } from "@/src/utils/constants";
import type { Overview, groupExpenses } from "@/src/services/expense-overview";
import { usd } from "@/src/services/expense.service";
import { OrderCard, request } from "./Shopping";
import styles from "./dashboard/ShoppingChat.module.css";
import css from "./Expenses.module.css";

type Detail = NonNullable<Awaited<ReturnType<typeof groupExpenses>>>;
function useExpenses<T>(url: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const res = await fetch(url, {
          signal: controller.signal,
          cache: "no-store",
        });
        const value = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setData(undefined);
          setError(value.error || "Unable to load expenses.");
          return;
        }
        setData(value);
        setError("");
      } catch {
        if (!controller.signal.aborted)
          setError("Couldn’t refresh expenses. Try again.");
      }
      if (!controller.signal.aborted) timer = setTimeout(load, 20000);
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, revision]);
  return { data, error, refresh: () => setRevision((n) => n + 1) };
}

function Balance({ cents }: { cents: number }) {
  return (
    <span
      className={cents === 0 ? css.even : cents > 0 ? css.credit : css.debit}
    >
      {cents === 0 ? (
        "Settled up"
      ) : (
        <>
          {cents > 0 ? "Owes you" : "You owe"}
          <strong>{usd(Math.abs(cents))}</strong>
        </>
      )}
    </span>
  );
}

function People({ people }: Pick<Overview, "people">) {
  const owed = people.reduce((sum, p) => sum + Math.max(p.cents, 0), 0);
  const owe = people.reduce((sum, p) => sum + Math.max(-p.cents, 0), 0);
  return (
    <>
      <div className={css.totals}>
        <div>
          You’re owed<strong>{usd(owed)}</strong>
        </div>
        <div>
          You owe<strong>{usd(owe)}</strong>
        </div>
      </div>
      <div className={css.list}>
        {people.map((p) => (
          <details key={p.id} className={css.person}>
            <summary className={css.row}>
              <span className={css.avatar}>
                {p.name
                  .trim()
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((s) => s.charAt(0))
                  .join("")
                  .toUpperCase()}
              </span>
              <span className={css.label}>
                {p.name}
                <small>
                  {p.groups.length === 1
                    ? p.groups[0].name
                    : p.groups.length + " groups"}
                </small>
              </span>
              <Balance cents={p.cents} />
              <CaretRightIcon className={css.caret} size={15} />
            </summary>
            <div className={css.breakdown}>
              {p.groups.map((g) => (
                <div key={g.id}>
                  <span>{g.name}</span>
                  <Balance cents={g.cents} />
                </div>
              ))}
            </div>
          </details>
        ))}
        {!people.length && <p>No other members in your groups yet.</p>}
      </div>
    </>
  );
}

function OverviewList({
  tab,
  open,
}: {
  tab: string;
  open: (group: number) => void;
}) {
  const { data, error, refresh } = useExpenses<Overview>("/api/expenses");
  return (
    <>
      <div className={css.heading}>
        <Text fw={650}>
          {tab === "People" ? "Balances by person" : "All groups"}
        </Text>
        <Button
          variant="subtle"
          color={GREEN}
          onClick={refresh}
          leftSection={<ArrowClockwiseIcon />}
        >
          Refresh
        </Button>
      </div>
      {error && <Alert color="red">{error}</Alert>}
      {!data && !error && <Loader color={GREEN} />}
      {data &&
        (tab === "People" ? (
          <People people={data.people} />
        ) : (
          <div className={css.list}>
            {data.groups.map((g) => (
              <button
                type="button"
                className={css.row}
                key={g.id}
                onClick={() => open(g.id)}
              >
                <span className={css.avatar}>
                  <UsersThreeIcon size={23} />
                </span>
                <span className={css.label}>
                  {g.name}
                  <small>
                    {g.members} {g.members === 1 ? "member" : "members"} ·{" "}
                    {g.count} {g.count === 1 ? "expense" : "expenses"}
                  </small>
                </span>
                <span className={css.even}>
                  Group spent<strong>{usd(g.total)}</strong>
                </span>
                <CaretRightIcon size={16} />
              </button>
            ))}
            {!data.groups.length && <p>You haven’t joined any groups yet.</p>}
          </div>
        ))}
    </>
  );
}

function GroupLedger({
  group,
  user,
  back,
}: {
  group: number;
  user: number;
  back: () => void;
}) {
  const { data, error, refresh } = useExpenses<Detail>(
    "/api/expenses?group=" + group,
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  return (
    <>
      <div className={css.heading}>
        <Button
          variant="subtle"
          color={GREEN}
          leftSection={<ArrowLeftIcon />}
          onClick={back}
        >
          All groups
        </Button>
        <Button
          variant="subtle"
          color={GREEN}
          onClick={refresh}
          disabled={busy}
          leftSection={<ArrowClockwiseIcon />}
        >
          Refresh
        </Button>
      </div>
      {(error || failure) && <Alert color="red">{error || failure}</Alert>}
      {!data && !error && <Loader color={GREEN} />}
      {data && (
        <Stack gap="md">
          <h2 className={css.title}>{data.name}</h2>
          {data.orders.length ? (
            data.orders.map((order) => (
              <OrderCard
                key={order.id}
                order={order}
                user={user}
                busy={busy}
                run={async (action) => {
                  if (action.kind !== "receive") return;
                  setBusy(true);
                  setFailure("");
                  try {
                    await request(group, action);
                  } catch (e) {
                    setFailure(
                      e instanceof Error
                        ? e.message
                        : "Unable to record repayment.",
                    );
                  } finally {
                    setBusy(false);
                    refresh();
                  }
                }}
              />
            ))
          ) : (
            <div className={styles.tile}>
              No expenses added to this group yet.
            </div>
          )}
        </Stack>
      )}
    </>
  );
}

export function Expenses({ user }: { user: number }) {
  const [tab, setTab] = useState("People");
  const [group, setGroup] = useState<number | null>(null);
  return (
    <section className={styles.workspace} aria-label="Expenses">
      <div className={css.inner}>
        <SegmentedControl
          fullWidth
          color={GREEN}
          size="md"
          radius="xl"
          data={["People", "Groups"]}
          value={tab}
          onChange={(value) => {
            setTab(value);
            setGroup(null);
          }}
        />
        {group === null ? (
          <OverviewList tab={tab} open={setGroup} />
        ) : (
          <GroupLedger
            key={group}
            group={group}
            user={user}
            back={() => setGroup(null)}
          />
        )}
      </div>
    </section>
  );
}
