// Process-local stand-ins for the two network drivers. Run the real SQL and triggers.
import { PGlite } from "@electric-sql/pglite"
export const db = new PGlite()
export const objects = new Map()
export function neon() {
  return {
    query(text, params = []) {
      return {
        text,
        params,
        then(resolve, reject) {
          return db
            .query(text, params)
            .then((r) => r.rows)
            .then(resolve, reject)
        },
      }
    },
    transaction(queries) {
      return db.transaction(async (tx) => {
        const results = []
        for (const q of queries)
          results.push((await tx.query(q.text, q.params)).rows)
        return results
      })
    },
  }
}
export class PutObjectCommand {
  constructor(input) {
    this.input = input
  }
}
export class DeleteObjectCommand extends PutObjectCommand {}
export class GetObjectCommand extends PutObjectCommand {}
export class S3Client {
  async send(command) {
    const { Key, Body } = command.input
    if (command instanceof DeleteObjectCommand) objects.delete(Key)
    else if (command instanceof GetObjectCommand)
      return { Body: { transformToByteArray: async () => objects.get(Key) } }
    else objects.set(Key, Body)
  }
}
