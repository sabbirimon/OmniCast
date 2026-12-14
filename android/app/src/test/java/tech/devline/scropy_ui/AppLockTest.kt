package tech.devline.scropy_ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tech.devline.scropy_ui.lock.AppLock
import tech.devline.scropy_ui.lock.AppLockState

class AppLockTest {

    // ── The PIN ─────────────────────────────────────────────────────────────

    @Test fun aPinOfTheRightShapeIsAccepted() {
        assertEquals("", AppLock.pinProblem("1234"))
        assertEquals("", AppLock.pinProblem("0001"))
        assertEquals("", AppLock.pinProblem("12345678"))
    }

    @Test fun aPinThatIsNotTheRightShapeIsRefused() {
        assertTrue(AppLock.pinProblem("12a4").isNotEmpty())
        assertTrue(AppLock.pinProblem("").isNotEmpty())
        assertTrue(AppLock.pinProblem(null).isNotEmpty())
        assertTrue(AppLock.pinProblem("12").isNotEmpty())
        assertTrue(AppLock.pinProblem("123456789").isNotEmpty())
        assertTrue(AppLock.pinProblem("1111").isNotEmpty())
    }

    @Test fun aRunOfConsecutiveDigitsIsAllowed() {
        // "1234" is one of the most common PINs there is, and refusing it
        // would be refusing the person a PIN they had already chosen.
        assertEquals("", AppLock.pinProblem("1234"))
        assertEquals("", AppLock.pinProblem("4321"))
        assertEquals("", AppLock.pinProblem("4567"))
    }

    // ── The pattern ─────────────────────────────────────────────────────────

    @Test fun aPatternOfTheRightShapeIsAccepted() {
        assertEquals("", AppLock.patternProblem(listOf(0, 1, 2, 5)))
        assertEquals("", AppLock.patternProblem(listOf(0, 1, 2, 3, 4, 5, 6, 7, 8)))
    }

    @Test fun aPatternThatIsNotTheRightShapeIsRefused() {
        // Too few dots.
        assertTrue(AppLock.patternProblem(listOf(0, 1, 2)).isNotEmpty())
        // Empty.
        assertTrue(AppLock.patternProblem(emptyList()).isNotEmpty())
        assertTrue(AppLock.patternProblem(null).isNotEmpty())
        // A dot that does not exist.
        assertTrue(AppLock.patternProblem(listOf(0, 1, 2, 9)).isNotEmpty())
        assertTrue(AppLock.patternProblem(listOf(0, 1, 2, -1)).isNotEmpty())
        // The same dot twice.
        assertTrue(AppLock.patternProblem(listOf(0, 1, 1, 2)).isNotEmpty())
    }

    @Test fun theDotsOfAPatternAreWrittenWithDashesBetweenThem() {
        assertEquals("0-1-2-5", AppLock.secretText(listOf(0, 1, 2, 5), AppLock.Kind.PATTERN))
        assertEquals("1234", AppLock.secretText("1234", AppLock.Kind.PIN))
    }

    @Test fun aPatternCannotTouchMoreThanNineDots() {
        // The grid has nine dots, so the check on the number of dots is
        // about the shape, not about the grid.
        assertEquals(9, AppLock.PATTERN_DOTS)
        assertEquals(9, AppLock.PATTERN_MAXIMUM)
        assertEquals(4, AppLock.PATTERN_MINIMUM)
    }

    // ── The secret ──────────────────────────────────────────────────────────

    @Test fun theRightSecretOpensTheLockAndAWrongOneDoesNot() {
        val lock = AppLockState()
        assertEquals("", lock.setSecret("1357", AppLock.Kind.PIN))
        assertTrue(lock.matches("1357").ok)
        assertFalse(lock.matches("1358").ok)
    }

    @Test fun theSameSecretAlwaysOpensIt() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        for (attempt in 0 until 5) {
            assertTrue("the secret did not open the lock on try " + attempt, lock.matches("1357").ok)
        }
    }

    @Test fun theSecretIsNotWrittenDownAnywhere() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        // What is kept is the hash of the master, and the master is a
        // stretch of the PIN. The PIN itself is nowhere in what is stored.
        val stored = lock.stored!!
        assertFalse(stored.hash.contains("1357"))
        assertFalse(stored.salt.contains("1357"))
        assertEquals(64, stored.hash.length)
        assertEquals(32, stored.salt.length)
    }

    @Test fun theStoredHashIsOfTheMasterAndNotOfTheSecret() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        val master = lock.masterSecret!!
        assertFalse(master.contains("1357"))
        // The hash is of the master, so it is checked against the master.
        assertTrue(AppLock.matchesSecret(master, lock.stored))
        // And not against the secret itself.
        assertFalse(AppLock.matchesSecret("1357", lock.stored))
    }

    @Test fun twoLocksWithTheSameSecretHaveDifferentHashes() {
        // The salt is random, so a file of hashes does not say which ones are
        // the same secret.
        val one = AppLockState()
        val two = AppLockState()
        one.setSecret("1357", AppLock.Kind.PIN)
        two.setSecret("1357", AppLock.Kind.PIN)
        assertNotEquals(one.stored!!.salt, two.stored!!.salt)
        assertNotEquals(one.stored!!.hash, two.stored!!.hash)
    }

    @Test fun theStretchOfTheSecretIsTheSameEveryTime() {
        assertEquals(AppLock.masterFromSecret("1357"), AppLock.masterFromSecret("1357"))
        assertNotEquals(AppLock.masterFromSecret("1357"), AppLock.masterFromSecret("1358"))
    }

    // ── The lockout ─────────────────────────────────────────────────────────

    @Test fun fiveWrongTriesPutTheLockToSleepForThirtySeconds() {
        var time = 1_000_000L
        val lock = AppLockState(now = { time })
        lock.setSecret("1357", AppLock.Kind.PIN)
        for (attempt in 1..4) {
            assertFalse(lock.matches("0000").ok)
        }
        // The fifth wrong try starts the wait.
        lock.matches("0000")
        assertTrue(lock.waitRemaining() > 0)
        assertEquals(30_000L, lock.waitRemaining())
        // The lock waits thirty seconds.
        time += 30_000L
        assertEquals(0L, lock.waitRemaining())
    }

    @Test fun theRightSecretDoesNotOpenTheLockWhileItIsWaiting() {
        var time = 1_000_000L
        val lock = AppLockState(now = { time })
        lock.setSecret("1357", AppLock.Kind.PIN)
        for (attempt in 1..5) lock.matches("0000")
        // The wait is on, so the secret is not even checked.
        val answer = lock.matches("1357")
        assertFalse(answer.ok)
        assertTrue(answer.message.contains("Too many wrong tries"))
        // After the wait the right secret opens it.
        time += 30_000L
        assertTrue(lock.matches("1357").ok)
    }

    @Test fun theTriesAreCounted() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        assertEquals(0, lock.tries)
        lock.matches("0000")
        assertEquals(1, lock.tries)
        lock.matches("0000")
        assertEquals(2, lock.tries)
    }

    // ── The lock itself ─────────────────────────────────────────────────────

    @Test fun theLockIsOffWhenThereIsNoSecret() {
        val lock = AppLockState()
        assertFalse(lock.enabled)
        assertFalse(lock.isLocked())
        assertNull(lock.stored)
    }

    @Test fun theLockIsOnWhenTheSecretIsSet() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        assertTrue(lock.enabled)
        assertTrue(lock.lockNow())
        assertTrue(lock.isLocked())
    }

    @Test fun theSecretCanOnlyBeClearedWithTheSecret() {
        val lock = AppLockState()
        lock.setSecret("1357", AppLock.Kind.PIN)
        assertTrue(lock.clearSecret("0000").isNotEmpty())
        assertTrue(lock.enabled)
        assertEquals("", lock.clearSecret("1357"))
        assertFalse(lock.enabled)
        assertNull(lock.stored)
    }

    @Test fun theLockAsksEveryTimeInTheLaunchMode() {
        var time = 1_000_000L
        val lock = AppLockState(now = { time })
        lock.setSecret("1357", AppLock.Kind.PIN)
        lock.setMode(AppLock.Mode.LAUNCH)
        assertTrue(lock.matches("1357").ok)
        // The lock is open until it is locked again.
        assertFalse(lock.isLocked())
        lock.lockNow()
        assertTrue(lock.isLocked())
        // An hour later it is still locked, because the launch mode asks
        // every time and never on its own.
        time += 3_600_000L
        assertTrue(lock.isLocked())
    }

    @Test fun theLockAsksAfterItHasBeenLeftAloneInTheIdleMode() {
        var time = 1_000_000L
        val lock = AppLockState(now = { time })
        lock.setSecret("1357", AppLock.Kind.PIN)
        lock.setMode(AppLock.Mode.IDLE, 5)
        assertTrue(lock.matches("1357").ok)
        // It is still open after four minutes.
        time += 4 * 60_000L
        assertFalse(lock.isLocked())
        // And it is locked after six.
        time += 2 * 60_000L
        assertTrue(lock.isLocked())
    }

    @Test fun theIdleTimeIsOneOfTheOnesThatAreOffered() {
        val lock = AppLockState()
        lock.setMode(AppLock.Mode.IDLE, 17)
        assertEquals(5, lock.idleMinutes)
        for (minutes in AppLock.IDLE_MINUTES) {
            lock.setMode(AppLock.Mode.IDLE, minutes)
            assertEquals(minutes, lock.idleMinutes)
        }
    }

    @Test fun theIdleChoicesAreTheOnesTheDesktopOffers() {
        assertEquals(listOf(1, 2, 5, 10, 15, 30, 60), AppLock.IDLE_MINUTES)
    }

    // ── The storage of the settings ────────────────────────────────────────

    @Test fun theKindAndTheModeAreReadFromTheirNames() {
        assertEquals(AppLock.Kind.PIN, AppLock.Kind.of("pin"))
        assertEquals(AppLock.Kind.PATTERN, AppLock.Kind.of("pattern"))
        assertEquals(AppLock.Kind.PIN, AppLock.Kind.of("nothing"))
        assertEquals(AppLock.Mode.LAUNCH, AppLock.Mode.of("launch"))
        assertEquals(AppLock.Mode.IDLE, AppLock.Mode.of("idle"))
        assertEquals(AppLock.Mode.LAUNCH, AppLock.Mode.of(null))
    }

    @Test fun theKindIsTheShapeOfTheSecret() {
        val lock = AppLockState()
        assertEquals("", lock.setSecret("1357"))
        assertEquals(AppLock.Kind.PIN, lock.kind)
        assertTrue(lock.matches("1357").ok)

        // A pattern is a different shape of secret, so setting one changes
        // the kind and the old secret stops working.
        val pattern = AppLockState()
        assertEquals("", pattern.setSecret(listOf(0, 1, 2, 5), AppLock.Kind.PATTERN))
        assertEquals(AppLock.Kind.PATTERN, pattern.kind)
        assertTrue(pattern.matches(listOf(0, 1, 2, 5)).ok)
        assertFalse(pattern.matches("0125").ok)
    }

    @Test fun theLockSurvivesTheRoundTripThroughTheStore() {
        val lock = AppLockState()
        assertEquals("", lock.setSecret("2468"))
        lock.setMode(AppLock.Mode.IDLE, 15)
        val store = lock.toStore()
        assertTrue(store.enabled)
        assertEquals("pin", store.kind)
        assertEquals("idle", store.mode)
        assertEquals(15, store.idleMinutes)
        assertNotNull(store.stored())
        // The secret is not in the store, only its hash.
        assertFalse(store.hash.contains("2468"))
        assertFalse(store.salt.contains("2468"))
    }

    @Test fun aLockReadBackFromTheStoreComesBackLocked() {
        val lock = AppLockState()
        lock.setSecret("2468")
        val store = lock.toStore()
        // The lock that comes back from the disk has not been opened yet.
        val read = AppLockState()
        read.restore(store.stored()!!, store.lastUsed)
        assertTrue(read.isLocked())
        assertTrue(read.matches("2468").ok)
    }
}
