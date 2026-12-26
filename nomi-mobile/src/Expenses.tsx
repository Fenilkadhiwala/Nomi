import { useTheme } from "./ThemeProvider";
import { useState } from "react";
import {
  ActivityIndicator,
  View,
  ScrollView,
  RefreshControl,
} from "react-native";
import { ArrowLeft, Wallet, Users } from "lucide-react-native";
import { useResource, useRefresh } from "./hooks";
import { useShop } from "./Shopping";
import { Claims, Order } from "./Orders";
import { T, Title, Hint, Tag, Pick, Entry, Btn, Empty, ErrorText } from "./ui";
import { usd, type Receipt } from "./shared/expense.service";
import type { Overview } from "./models";

function Balance({ amount }: { amount: number }) {
  const { c } = useTheme();

  return (
    <T bold color={amount < 0 ? c.red : amount ? c.blue : c.sub}>
      {amount
        ? (amount > 0 ? "Owes you " : "You owe ") + usd(Math.abs(amount))
        : "Settled"}
    </T>
  );
}
export function Expenses({ user }: { user: number }) {
  const { c, s } = useTheme();

  const { data, error, refresh, loading } = useResource<Overview>("expenses");
  const [groups, set] = useState(false),
    [person, expand] = useState<number>(),
    [group, select] = useState<number>();
  useRefresh(refresh, 30000);
  if (group)
    return (
      <Detail
        key={group}
        group={group}
        user={user}
        back={() => {
          select(undefined);
          void refresh();
        }}
      />
    );
  const people = data?.people ?? [];
  const owed = people.reduce((v, m) => v + Math.max(0, m.cents), 0),
    owe = people.reduce((v, m) => v - Math.min(0, m.cents), 0);
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={<RefreshControl refreshing={false} onRefresh={refresh} />}
    >
      <Title>Expenses</Title>
      <View
        style={[
          s.between,
          s.card,
          { flexDirection: "row", paddingVertical: 20 },
        ]}
      >
        {["You’re owed", "You owe"].map((v, i) => (
          <View key={v} style={s.fill}>
            <T size={14} color={c.sub}>
              {v}
            </T>
            <T
              display
              size={25}
              color={i ? c.ink : c.blue}
              adjustsFontSizeToFit
              lines={1}
            >
              {data ? usd(i ? owe : owed) : "—"}
            </T>
          </View>
        ))}
      </View>
      <View style={s.row}>
        <Pick active={!groups} label="People" onPress={() => set(false)} />
        <Pick active={groups} label="Groups" onPress={() => set(true)} />
      </View>
      <ErrorText message={error} />
      {loading && <ActivityIndicator />}
      {data &&
        (groups ? (
          data.groups.map((g) => (
            <View key={g.id} style={s.card}>
              <Entry
                start={<Users color={c.blue} size={21} />}
                label={g.name}
                caption={`${g.count} ${g.count === 1 ? "expense" : "expenses"} · ${g.members} ${g.members === 1 ? "person" : "people"}`}
                end={<T bold>{usd(g.total)}</T>}
                onPress={() => select(g.id)}
              />
            </View>
          ))
        ) : !people.length ? (
          <Empty
            icon={Wallet}
            title="No balances yet"
            copy="Members of all your groups will appear here."
          />
        ) : (
          people.map((p) => (
            <View key={p.id} style={s.card}>
              <Entry
                label={p.name}
                caption={
                  p.groups.length +
                  (p.groups.length === 1 ? " group" : " groups")
                }
                onPress={() => expand(person === p.id ? undefined : p.id)}
                end={<Balance amount={p.cents} />}
              />
              {person === p.id &&
                p.groups.map((g) => (
                  <Entry
                    key={g.id}
                    label={g.name}
                    end={<Balance amount={g.cents} />}
                    onPress={() => select(g.id)}
                  />
                ))}
            </View>
          ))
        ))}
    </ScrollView>
  );
}
function Detail({
  user,
  group,
  back,
}: {
  user: number;
  group: number;
  back: () => void;
}) {
  const { s } = useTheme();

  const shop = useShop(group, user);
  const { data, error, refresh, loading } = useResource<{
    name: string;
    orders: Receipt[];
  }>("expenses?group=" + group);
  useRefresh(refresh, 25000);
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={
        <RefreshControl
          refreshing={false}
          onRefresh={() => {
            void refresh();
            void shop.refresh();
          }}
        />
      }
    >
      <View style={s.row}>
        <Btn small tone="plain" icon={ArrowLeft} onPress={back}>
          All expenses
        </Btn>
      </View>
      {loading && <ActivityIndicator />}
      <ErrorText message={error || shop.error} />
      {data && (
        <>
          <Title>{data.name}</Title>
          <Hint>Confirmed expenses · {data.orders.length}</Hint>
          <Claims shop={shop} />
          {!data.orders.length && <Tag>No expenses yet</Tag>}
          {data.orders.map((o) => (
            <Order
              key={o.id}
              order={shop.state?.orders.find((r) => r.id === o.id) ?? o}
              shop={shop}
              after={refresh}
            />
          ))}
        </>
      )}
    </ScrollView>
  );
}
