// Minimal, domain-neutral state machine used to smoke-test the formal toolchain.
// It intentionally contains no 10-turn-4X game rules.
module toolchainSmoke {
  var counter: int

  // The safety predicate used by model checking and the ITF replay test.
  val bounded = and {
    counter >= 0,
    counter <= 3,
  }

  // Deliberately false after the fourth state; useful for proving that a
  // selected invariant actually exercises the checker.
  val deliberatelyFalse = counter < 3

  action init = counter' = 0

  // A finite, deterministic 0 -> 1 -> 2 -> 3 -> 0 cycle.
  action step = counter' = if (counter < 3) counter + 1 else 0

  // A deterministic run test that traverses one complete cycle.
  run cycleTest = {
    init
      .then(step)
      .then(step)
      .then(step)
      .then(step)
      .expect(and {
        counter == 0,
        bounded,
      })
  }
}
