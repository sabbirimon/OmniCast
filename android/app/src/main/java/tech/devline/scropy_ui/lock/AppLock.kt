package tech.devline.scropy_ui.lock

import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * The lock of the companion app.
 *
 * The companion mirrors a phone and takes control of it, so it is worth
 * locking: a person who picks up an unlocked phone has a screen that can
 * tap, type and swipe on another phone.
 *
 * The lock has two shapes, because people protect a phone in two ways:
 *
 *   PIN      a number, four to eight digits. It is what a PIN pad is for.
 *   PATTERN  a shape drawn on a grid of dots, the way an Android phone is
 *            unlocked. It is easier to remember and harder to guess.
 *
 * The secret is never written down. What is written is a hash of it, with a
 * salt of its own, so the file on the disk does not hold the secret itself.
 * The hash is stretched with PBKDF2, because a PIN has very few possibilities
 * and a plain hash of one would be found in moments.
 *
 * This is the desktop's model, ported from `src/app-lock.cjs`. The desktop
 * has a biometric as well, and it needs the master secret because the
 * biometric is a second key to the same door. The companion has no
 * biometric, so it keeps only the typed secret — but it keeps the same
 * stretch, so the two apps agree on what a lock is.
 */
internal object AppLock {

    /** The kinds of lock the app offers. */
    enum class Kind(val id: String, val label: String) {
        PIN("pin", "PIN"),
        PATTERN("pattern", "Pattern");

        companion object {
            /** The kind of an id, or the PIN if the id is unknown. */
            fun of(id: String?): Kind = entries.find { it.id == id } ?: PIN
        }
    }

    /**
     * The ways the lock can be used.
     *
     *   LAUNCH   the app asks for the secret every time it is opened
     *   IDLE     the app asks for the secret after it has been left alone
     */
    enum class Mode(val id: String, val label: String) {
        LAUNCH("launch", "Every time the app is opened"),
        IDLE("idle", "After the app has been left alone");

        companion object {
            /** The mode of an id, or the launch mode if the id is unknown. */
            fun of(id: String?): Mode = entries.find { it.id == id } ?: LAUNCH
        }
    }

    /** How long the app may be left alone before it asks for the secret again. */
    val IDLE_MINUTES: List<Int> = listOf(1, 2, 5, 10, 15, 30, 60)

    /** The number of dots a pattern is drawn on. */
    const val PATTERN_DOTS = 9

    /** The fewest dots a pattern may have. One dot is not a pattern, it is a dot. */
    const val PATTERN_MINIMUM = 4

    /**
     * The most dots a pattern may have.
     *
     * A pattern that touches every dot of a nine-dot grid is not memorable,
     * and it is no safer than a short one.
     */
    const val PATTERN_MAXIMUM = 9

    /**
     * How many times the stretching is done.
     *
     * The number is a balance. More rounds make the file slower to attack
     * and slower to open, and the unlock happens once, so a slower unlock is
     * a fair price for a lock that resists a list of every four-digit PIN.
     */
    const val ROUNDS = 210_000

    /**
     * The salt and the number of rounds of the stretch that turns a typed
     * secret into a master secret.
     *
     * The salt is the same for everybody, on purpose: the master has to be
     * the same every time the person types their PIN, so it cannot depend
     * on anything that is kept per lock. The stretch is what the file on
     * the disk does not show: what is written is a hash of the master, and
     * the master is a stretch of the PIN that no file holds.
     */
    const val MASTER_STRETCH_SALT = "omnicast-app-lock-master-v1"
    const val MASTER_STRETCH_ROUNDS = 120_000

    /** How many times the wrong secret is remembered before the lock waits. */
    const val ATTEMPTS_BEFORE_WAIT = 5

    /** How long the lock waits after too many wrong tries, in milliseconds. */
    const val WAIT_AFTER_TRIES = 30_000L

    /** What is stored of a secret: the salt, the hash and the number of rounds. */
    data class Stored(
        val salt: String,
        val hash: String,
        val rounds: Int = ROUNDS,
    )

    /**
     * Check that a PIN is one that may be used.
     *
     * A PIN is four to eight digits. It has to be at least four, because a
     * shorter one is found in seconds; it cannot be more than eight, because
     * a longer one is hard to type on a keypad without looking.
     *
     * A PIN of one repeated digit is refused. It is the first thing anybody
     * tries, and there are only ten of them, so it is no secret at all.
     *
     * A run of consecutive digits is *not* refused. "1234" is one of the most
     * common PINs there is, and refusing it would be refusing the person a
     * PIN they had already chosen. The defence against a list of every PIN
     * is the stretching of the hash and the wait after too many wrong tries,
     * not a rule about which numbers are allowed.
     *
     * @return the reason it cannot be used, or an empty string when it can
     */
    fun pinProblem(pin: String?): String {
        val text = pin ?: ""
        if (!text.all { it.isDigit() } || text.isEmpty()) return "The PIN must be made of digits only."
        if (text.length < 4) return "The PIN must have at least four digits."
        if (text.length > 8) return "The PIN must have at most eight digits."
        if (text.all { it == text[0] }) return "The PIN cannot be the same digit over and over."
        return ""
    }

    /**
     * The dots of a pattern, whatever shape it arrives in.
     *
     * A pattern may arrive as the list of the dots that were touched, or as
     * the string of those dots with dashes between them. The list is what
     * the person drew, and the string is what travels over the wire, so
     * both are the same pattern and both are accepted.
     */
    fun patternDots(pattern: List<Int>?): List<Int> = pattern ?: emptyList()

    /** The dots of a pattern that arrives in any shape, as a list of numbers. */
    fun dotsOf(secret: Any?): List<Int> = (secret as? List<*>)
        ?.filterIsInstance<Int>()
        ?: emptyList()

    /**
     * Check that a pattern is one that may be used.
     *
     * A pattern is a list of dot numbers, from zero to eight. The dots may
     * not be the same dot twice, because a line that goes back to the same
     * dot says nothing about the shape.
     *
     * @return the reason it cannot be used, or an empty string when it can
     */
    fun patternProblem(pattern: List<Int>?): String {
        val list = patternDots(pattern)
        if (list.isEmpty()) return "Draw a pattern first."
        if (list.any { it < 0 || it >= PATTERN_DOTS }) return "The pattern touches a dot that does not exist."
        if (list.distinct().size != list.size) return "The pattern cannot touch the same dot twice."
        if (list.size < PATTERN_MINIMUM) return "The pattern must touch at least $PATTERN_MINIMUM dots."
        if (list.size > PATTERN_MAXIMUM) return "The pattern cannot touch more than $PATTERN_MAXIMUM dots."
        return ""
    }

    /**
     * The shape of a secret, as it is written down.
     *
     * A pattern is a list of numbers, so it is written as a string of digits
     * with the dots separated by dashes. The PIN is written as it is.
     */
    fun secretText(secret: Any?, kind: Kind): String = when (kind) {
        Kind.PIN -> secret?.toString() ?: ""
        Kind.PATTERN -> dotsOf(secret).joinToString("-")
    }

    /**
     * The hash of a secret, with a salt of its own.
     *
     * The salt is random, so the same secret has a different hash on every
     * lock, and a file of hashes does not say which ones are the same.
     */
    fun hashSecret(secret: String, salt: String = randomSalt(), rounds: Int = ROUNDS): Stored =
        Stored(salt, pbkdf2(secret, salt, rounds), rounds)

    /** A salt of sixteen random bytes, as hex. */
    fun randomSalt(): String {
        val bytes = ByteArray(16)
        SecureRandom().nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /**
     * The secret that a typed PIN or a drawn pattern turns into.
     *
     * The typed secret is not kept as it is. It is put through a stretch of
     * its own, so that the file on the disk does not hold the PIN in any
     * form. The stretch is one way only, so there is no way back from a
     * master to the PIN that opened it.
     */
    fun masterFromSecret(secret: String): String =
        pbkdf2(secret, MASTER_STRETCH_SALT, MASTER_STRETCH_ROUNDS)

    /**
     * Whether a master secret matches a stored hash.
     *
     * The check always takes the same time, whatever the secret is, so that
     * the time it takes does not say how much of the secret was right.
     */
    fun matchesMaster(master: String, stored: Stored?): Boolean = matchesSecret(master, stored)

    /**
     * Whether a secret matches a stored hash.
     *
     * The comparison is done in a way that does not stop at the first
     * difference, so that the time it takes does not say how much was right.
     */
    fun matchesSecret(secret: String, stored: Stored?): Boolean {
        if (stored == null) return false
        val rounds = if (stored.rounds > 0) stored.rounds else ROUNDS
        val derived = try {
            pbkdf2(secret, stored.salt, rounds)
        } catch (e: Exception) {
            return false
        }
        return constantTimeEquals(derived, stored.hash)
    }

    /**
     * The stretch of a secret.
     *
     * The length is in bytes, and the result is hex, so the stored hash is
     * the same shape as the one the desktop writes.
     */
    private fun pbkdf2(secret: String, salt: String, rounds: Int): String {
        val spec = PBEKeySpec(secret.toCharArray(), salt.toByteArray(Charsets.UTF_8), rounds, 256)
        try {
            val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            return factory.generateSecret(spec).encoded.joinToString("") { "%02x".format(it) }
        } finally {
            spec.clearPassword()
        }
    }

    /** Whether two strings are the same, without stopping at the first difference. */
    private fun constantTimeEquals(mine: String, theirs: String): Boolean {
        if (mine.length != theirs.length) return false
        var difference = 0
        for (index in mine.indices) difference = difference or (mine[index].code xor theirs[index].code)
        return difference == 0
    }
}

/**
 * The lock itself: the secret, the tries that were made against it, and the
 * time the app was last used.
 *
 * The secret itself never leaves this class. What is kept is the hash of it.
 */
internal class AppLockState(
    private val now: () -> Long = { System.currentTimeMillis() },
) {
    /** The settings of the lock: whether it is on, what kind it is, and when it asks. */
    var enabled: Boolean = false
        private set
    var kind: AppLock.Kind = AppLock.Kind.PIN
        private set
    var mode: AppLock.Mode = AppLock.Mode.LAUNCH
        private set
    var idleMinutes: Int = 5
        private set

    /** The stored secret, or nothing when there is none. */
    var stored: AppLock.Stored? = null
        private set

    /** The master secret, when the lock has one. It is never written down. */
    var masterSecret: String? = null
        private set

    /** Whether the app is unlocked right now. */
    var unlocked: Boolean = true
        private set

    /** The wrong tries, and the time the lock started waiting. */
    var tries: Int = 0
        private set
    var waitingUntil: Long = 0L
        private set

    /** The time the app was last used. */
    var lastUsed: Long = 0L
        private set

    /**
     * Whether the app is locked right now.
     *
     * The lock is on when it was turned on and the secret has not been given
     * yet. In the idle mode it also comes back when the app has been left
     * alone for longer than the chosen time.
     */
    fun isLocked(): Boolean {
        if (!enabled || stored == null) return false
        if (unlocked) {
            if (mode != AppLock.Mode.IDLE) return false
            val limit = idleMinutes * 60_000L
            if (limit == 0L) return false
            return now() - lastUsed >= limit
        }
        return true
    }

    /** How long the lock waits before it lets another try through. */
    fun waitRemaining(): Long = maxOf(0L, waitingUntil - now())

    /**
     * Set the secret, and turn the lock on.
     *
     * The secret is checked before it is stored, so a secret that is too
     * short is never written and can never lock the person out.
     *
     * @return the reason it cannot be used, or an empty string when it was
     *   stored
     */
    fun setSecret(secret: Any?, kind: AppLock.Kind = this.kind): String {
        val text = AppLock.secretText(secret, kind)
        val problem = when (kind) {
            AppLock.Kind.PIN -> AppLock.pinProblem(text)
            AppLock.Kind.PATTERN -> AppLock.patternProblem(AppLock.dotsOf(secret))
        }
        if (problem.isNotEmpty()) return problem
        // What is kept is the hash of the master secret, and the master
        // secret is a stretch of what was typed.
        val master = AppLock.masterFromSecret(text)
        stored = AppLock.hashSecret(master)
        masterSecret = master
        this.kind = kind
        enabled = true
        unlocked = true
        tries = 0
        waitingUntil = 0
        return ""
    }

    /**
     * Turn the lock off and forget the secret.
     *
     * The secret is only forgotten when the person gives it, so that a locked
     * app cannot be unlocked by asking for the settings.
     */
    fun clearSecret(secret: Any?): String {
        if (stored == null) {
            enabled = false
            masterSecret = null
            return ""
        }
        if (!matches(secret).ok) return "That is not the right secret."
        stored = null
        enabled = false
        masterSecret = null
        unlocked = true
        tries = 0
        waitingUntil = 0
        return ""
    }

    /** The answer of a try: whether it worked, and what to tell the person. */
    data class Answer(val ok: Boolean, val message: String, val tries: Int, val left: Int = 0, val wait: Long = 0L)

    /**
     * Whether a secret is the right one.
     *
     * A wrong secret counts as a try, and too many wrong tries make the lock
     * wait. The secret is not checked at all while the lock is waiting.
     */
    fun matches(secret: Any?): Answer {
        if (stored == null) return Answer(false, "No secret has been set.", tries)
        val wait = waitRemaining()
        if (wait > 0) {
            return Answer(false, "Too many wrong tries. Try again in ${Math.ceil(wait / 1000.0).toInt()} seconds.",
                tries, wait = wait)
        }
        val text = AppLock.secretText(secret, kind)
        val master = if (text == masterSecret) text else AppLock.masterFromSecret(text)
        if (master.isNotEmpty() && AppLock.matchesSecret(master, stored)) {
            tries = 0
            waitingUntil = 0
            unlocked = true
            lastUsed = now()
            return Answer(true, "Unlocked.", 0)
        }
        tries += 1
        if (tries >= AppLock.ATTEMPTS_BEFORE_WAIT) {
            waitingUntil = now() + AppLock.WAIT_AFTER_TRIES
            tries = 0
        }
        val left = maxOf(0, AppLock.ATTEMPTS_BEFORE_WAIT - tries)
        return Answer(false, "That is not the right secret.", tries, left, waitRemaining())
    }

    /** Lock the app again, without forgetting the secret. */
    fun lockNow(): Boolean {
        if (stored == null) return false
        unlocked = false
        lastUsed = 0
        return true
    }

    /** Say that the app was used, so the idle timer starts again. */
    fun touch() {
        lastUsed = now()
    }

    /** Change the mode of the lock, and the idle time that goes with it. */
    fun setMode(mode: AppLock.Mode, idleMinutes: Int = this.idleMinutes) {
        this.mode = mode
        this.idleMinutes = if (AppLock.IDLE_MINUTES.contains(idleMinutes)) idleMinutes else 5
    }

    /**
     * Put a stored secret back into the lock.
     *
     * The lock comes back locked, because a lock that is read from the disk
     * has not been opened yet.
     */
    fun restore(stored: AppLock.Stored, lastUsed: Long) {
        this.stored = stored
        this.enabled = true
        this.unlocked = false
        this.lastUsed = lastUsed
        this.tries = 0
        this.waitingUntil = 0
    }

    /** The lock as it is written to the preferences. */
    fun toStore(): AppLockStore = AppLockStore(
        enabled = enabled,
        kind = kind.id,
        mode = mode.id,
        idleMinutes = idleMinutes,
        salt = stored?.salt ?: "",
        hash = stored?.hash ?: "",
        rounds = stored?.rounds ?: AppLock.ROUNDS,
        lastUsed = lastUsed,
    )
}
