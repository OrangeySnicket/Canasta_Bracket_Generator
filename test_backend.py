import tourn_gen
import time

print("Starting generation for 8 players...")
start = time.time()
result = tourn_gen.generate_canasta_bracket(8)
end = time.time()

if result:
    participants, rounds = result
    print(f"Success! Generated {len(rounds)} rounds in {end - start:.2f} seconds.")
else:
    print("Failed to generate schedule.")
