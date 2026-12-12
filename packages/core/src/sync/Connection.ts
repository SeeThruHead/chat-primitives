import { Schema } from "effect"
import { dual } from "effect/Function"
import { FeedItem } from "./ThreadFeed.ts"

export const Connection = Schema.Union([
  Schema.TaggedStruct("Connecting", {}),
  Schema.TaggedStruct("Live", {}),
  Schema.TaggedStruct("Offline", { attempt: Schema.Int, reason: Schema.String }),
  Schema.TaggedStruct("Resyncing", {}),
  Schema.TaggedStruct("Missing", {})
]).pipe(Schema.toTaggedUnion("_tag"))

export type Connection = typeof Connection.Type

export const initial: Connection = Connection.cases.Connecting.make({})

const live = Connection.cases.Live.make({})

export const apply: {
  (item: FeedItem): (connection: Connection) => Connection
  (connection: Connection, item: FeedItem): Connection
} = dual(2, (connection: Connection, item: FeedItem): Connection =>
  FeedItem.match(item, {
    Opened: () => live,
    Received: () => (Connection.guards.Live(connection) ? connection : live),
    Resyncing: () => Connection.cases.Resyncing.make({}),
    Resynced: () => connection,
    Lost: ({ attempt, reason }) => Connection.cases.Offline.make({ attempt, reason }),
    Missing: () => Connection.cases.Missing.make({})
  })
)

export const isOnline = (connection: Connection): boolean => Connection.guards.Live(connection)
