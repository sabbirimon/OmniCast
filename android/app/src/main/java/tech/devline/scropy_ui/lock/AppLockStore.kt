package tech.devline.scropy_ui.lock

import android.content.Context

/**
 * Where the lock of the companion is kept.
 *
 * The settings, the salt, the hash and the number of rounds are held in the
 * shared preferences of the app, and the time the app was last used is held
 * with them.
 *
 * The secret itself is never here. What is here is the hash of it, so the
 * file on the disk does not hold the secret itself.
 */
internal data class AppLockStore(
    val enabled: Boolean = false,
    val kind: String = AppLock.Kind.PIN.id,
    val mode: String = AppLock.Mode.LAUNCH.id,
    val idleMinutes: Int = 5,
    val salt: String = "",
    val hash: String = "",
    val rounds: Int = AppLock.ROUNDS,
    val lastUsed: Long = 0L,
) {
    /** The stored secret, when the file holds one. */
    fun stored(): AppLock.Stored? {
        if (salt.isEmpty() || hash.isEmpty()) return null
        return AppLock.Stored(salt, hash, rounds)
    }

    /** The kind of the secret. */
    fun kindOf(): AppLock.Kind = AppLock.Kind.of(kind)

    /** The mode of the lock. */
    fun modeOf(): AppLock.Mode = AppLock.Mode.of(mode)

    companion object {
        private fun store(context: Context) =
            context.getSharedPreferences("mobile_app_lock", Context.MODE_PRIVATE)

        /** Read the lock from the preferences. */
        fun read(context: Context): AppLockStore = with(store(context)) {
            AppLockStore(
                enabled = getBoolean("enabled", false),
                kind = getString("kind", AppLock.Kind.PIN.id) ?: AppLock.Kind.PIN.id,
                mode = getString("mode", AppLock.Mode.LAUNCH.id) ?: AppLock.Mode.LAUNCH.id,
                idleMinutes = getInt("idleMinutes", 5),
                salt = getString("salt", "") ?: "",
                hash = getString("hash", "") ?: "",
                rounds = getInt("rounds", AppLock.ROUNDS),
                lastUsed = getLong("lastUsed", 0L),
            )
        }

        /**
         * Write the lock to the preferences.
         *
         * The values are written one by one, so a change never leaves half of
         * a lock behind.
         */
        fun save(context: Context, value: AppLockStore) {
            store(context).edit()
                .putBoolean("enabled", value.enabled)
                .putString("kind", value.kind)
                .putString("mode", value.mode)
                .putInt("idleMinutes", value.idleMinutes)
                .putString("salt", value.salt)
                .putString("hash", value.hash)
                .putInt("rounds", value.rounds)
                .putLong("lastUsed", value.lastUsed)
                .apply()
        }
    }
}

/**
 * Read the lock out of the preferences and into a lock that can be used.
 *
 * The lock is off when the file holds no secret, because a lock that cannot
 * be opened is worse than no lock.
 */
internal fun AppLockStore.toLock(now: () -> Long = { System.currentTimeMillis() }): AppLockState {
    val lock = AppLockState(now)
    lock.setMode(modeOf(), idleMinutes)
    val stored = stored()
    if (enabled && stored != null) {
        lock.restore(stored, lastUsed)
    }
    return lock
}

/** Write the lock back into the preferences. */
internal fun AppLockState.saveTo(context: Context) {
    AppLockStore.save(context, toStore())
}
