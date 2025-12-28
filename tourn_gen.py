import random
import time
import math

class Participant:
    def __init__(self, name):
        self.name = name
        self.games_played = 0
        self.byes_count = 0
        self.played_with = {}  # {name: count of games shared}
        self.teammates = set() 
        self.opponents = set() # <--- Added back (caused the crash)
        self.interacted_with = set() # Set of names of everyone shared a table with

    def __repr__(self):
        return self.name

def generate_canasta_bracket(input_data, output_stream=None, progress_callback=None):
    def log(msg=""):
        if output_stream:
            output_stream.write(str(msg) + "\n")
        else:
            print(msg)

    # --- 1. SETUP ---
    if isinstance(input_data, int):
        names = [f"Player {i+1}" for i in range(input_data)]
    elif isinstance(input_data, str):
        names = input_data.split()
    else:
        names = input_data

    if len(names) < 4:
        log("Error: Minimum 4 participants required.")
        return

    MAX_ROUNDS = 7
    MAX_TABLES = 4
    
    # High attempts to find the "perfectly balanced" path
    attempts = 100
    
    best_schedule = None
    best_score = -float('inf')
    
    # Calculate total unique pairs possible for coverage check
    total_unique_pairs = len(names) * (len(names) - 1) / 2

    log(f"Generating optimized schedule for {len(names)} players...")
    log(f"Goal 1: 100% interaction (meet everyone once).")
    log(f"Goal 2: Even distribution (avoid playing same person too often).")
    log(f"Constraints: Max {MAX_ROUNDS} rounds, Max {MAX_TABLES} tables.")

    start_time = time.time()

    for attempt in range(attempts):
        # Report progress every 1000 attempts
        if progress_callback and attempt % 1000 == 0:
            progress_callback(attempt, attempts)

        # Time limit check (prevent long hangs, stops after 10s)
        if time.time() - start_time > 10 and best_schedule is not None:
            break

        participants = {name: Participant(name) for name in names}
        rounds = []
        
        for round_num in range(1, MAX_ROUNDS + 1):
            
            # --- Round Setup ---
            # Priority: Least games played > Most byes > Random
            all_p = list(participants.values())
            random.shuffle(all_p) 
            all_p.sort(key=lambda p: (p.games_played, -p.byes_count))
            
            current_round_tables = []
            pool = all_p[:] 
            
            consecutive_failures = 0
            
            # --- Table Generation ---
            while len(current_round_tables) < MAX_TABLES and len(pool) >= 4:
                
                if consecutive_failures >= len(pool):
                    break

                p1 = pool[0]
                candidates = pool[1:]
                
                # --- SCORING HEURISTIC ---
                def get_candidate_score(p, current_table_members):
                    score = 0
                    for m in current_table_members:
                        # 1. HARD RULE: No repeat teammates
                        if p.name in m.teammates: 
                            score -= 10000 
                        
                        # 2. INTERACTION HISTORY
                        times_met = m.played_with.get(p.name, 0)
                        
                        if times_met == 0:
                            # Huge bonus for new friends
                            score += 500 
                        else:
                            # Quadratic penalty for repeats.
                            # Met 1 time  -> penalty 100
                            # Met 2 times -> penalty 400
                            # Met 3 times -> penalty 900
                            score -= (times_met ** 2) * 100
                            
                    return score

                candidates.sort(key=lambda c: get_candidate_score(c, [p1]), reverse=True)
                
                found_match = False
                search_limit = min(len(candidates), 15)
                
                for i in range(search_limit):
                    if found_match: break
                    for j in range(i + 1, search_limit):
                        if found_match: break
                        for k in range(j + 1, search_limit):
                            p2, p3, p4 = candidates[i], candidates[j], candidates[k]
                            table = [p1, p2, p3, p4]
                            
                            if is_valid_table(table):
                                current_round_tables.append(table)
                                for p in table:
                                    pool.remove(p)
                                found_match = True
                                consecutive_failures = 0 
                                break
                
                if not found_match:
                    pool.append(pool.pop(0))
                    consecutive_failures += 1
            
            # --- Process Round ---
            round_info = []
            for table in current_round_tables:
                t1 = (table[0], table[1])
                t2 = (table[2], table[3])
                update_stats(table[0], table[1], [table[2], table[3]])
                update_stats(table[1], table[0], [table[2], table[3]])
                update_stats(table[2], table[3], [table[0], table[1]])
                update_stats(table[3], table[2], [table[0], table[1]])
                round_info.append({ "t1": t1, "t2": t2 })

            for p in pool:
                p.byes_count += 1
                
            rounds.append({'games': round_info, 'sitting_out': [p.name for p in pool]})

            # --- Check Coverage ---
            global_pairs = set()
            for p in participants.values():
                for other in p.interacted_with:
                    global_pairs.add(tuple(sorted((p.name, other))))
            
            current_coverage = len(global_pairs) / total_unique_pairs if total_unique_pairs > 0 else 0
            
            # STOP condition: Everyone has met at least once.
            if current_coverage >= 1.0:
                break 

        # --- SCORE THIS BRACKET ---
        score = 0
        
        # 1. Coverage (Did we meet everyone?)
        score += current_coverage * 100000
        
        # 2. Efficiency (Speed) - Only if coverage is good
        if current_coverage >= 1.0:
            score -= len(rounds) * 1000
        
        # 3. Balance (Games & Byes)
        g_counts = [p.games_played for p in participants.values()]
        score -= (max(g_counts) - min(g_counts)) * 500
        b_counts = [p.byes_count for p in participants.values()]
        score -= (max(b_counts) - min(b_counts)) * 500

        # 4. EVEN DISTRIBUTION CHECK
        distribution_penalty = 0
        for p in participants.values():
            counts = list(p.played_with.values())
            if not counts: continue
            
            met_counts = []
            for other_name in names:
                if other_name == p.name: continue
                met_counts.append(p.played_with.get(other_name, 0))
            
            spread = max(met_counts) - min(met_counts)
            if spread > 2:
                distribution_penalty += (spread - 2) * 5000 
            
            distribution_penalty += sum([c**2 for c in met_counts]) * 5

        score -= distribution_penalty
        
        # 5. Full Tables Bonus
        total_tables = sum(len(r['games']) for r in rounds)
        score += total_tables * 10

        if score > best_score:
            best_score = score
            best_schedule = (participants, rounds)

    # --- OUTPUT ---
    if not best_schedule:
        log("Could not generate a valid schedule.")
        return

    final_participants, final_rounds = best_schedule

    # --- POST-PROCESSING: PLAYING BYES ---
    # Ensure everyone has the same number of SCORING games.
    # Excess games are marked as "playing byes".
    min_games = min(p.games_played for p in final_participants.values())
    excess_games = {name: p.games_played - min_games for name, p in final_participants.items()}

    # Assign playing byes starting from the last round
    for r_data in reversed(final_rounds):
        for game in r_data['games']:
            game['playing_byes'] = []
            # Check all 4 players in the table
            players_in_game = [game['t1'][0], game['t1'][1], game['t2'][0], game['t2'][1]]
            
            for p in players_in_game:
                if excess_games[p.name] > 0:
                    game['playing_byes'].append(p.name)
                    excess_games[p.name] -= 1
    
    log("\n" + "="*50)
    log("           CANASTA TOURNAMENT BRACKET")
    log("="*50)
    
    for i, r_data in enumerate(final_rounds):
        log(f"\nROUND {i+1}")
        log("-" * 25)
        
        game_num = 1
        for game in r_data['games']:
            t1 = game['t1']
            t2 = game['t2']
            pb_text = ""
            if 'playing_byes' in game and game['playing_byes']:
                pb_text = f" [Playing Bye: {', '.join(game['playing_byes'])}]"
            log(f"Table {game_num}: {t1[0]} & {t1[1]}  vs  {t2[0]} & {t2[1]}{pb_text}")
            game_num += 1

        if r_data['sitting_out']:
            log(f"Sitting Out: {', '.join(sorted(r_data['sitting_out']))}")
        else:
            log("Sitting Out: None")
    
    log("\n" + "="*50)
    log("STATS & VALIDATION")
    log("="*50)
    log(f"{'Player':<12} | {'Gms':<3} | {'Byes':<4} | {'Met %':<5} | {'Max vs 1'}")
    log("-" * 60)
    
    for p_name in sorted(names):
        p = final_participants[p_name]
        
        met_count = len(p.interacted_with)
        possible = len(names) - 1
        pct = (met_count / possible) * 100 if possible > 0 else 0
        
        all_counts = [p.played_with.get(n, 0) for n in names if n != p.name]
        max_inter = max(all_counts) if all_counts else 0
        
        log(f"{p_name:<12} | {p.games_played:<3} | {p.byes_count:<4} | {int(pct)}%   | {max_inter}")

    all_interactions = set()
    for p in final_participants.values():
        for other in p.interacted_with:
            all_interactions.add(tuple(sorted((p.name, other))))
    
    total_coverage = (len(all_interactions) / total_unique_pairs) * 100 if total_unique_pairs > 0 else 0
    log("-" * 60)
    log(f"Total Group Coverage: {total_coverage:.1f}%")
    log(f"Total Rounds: {len(final_rounds)}")
    total_coverage = (len(all_interactions) / total_unique_pairs) * 100 if total_unique_pairs > 0 else 0
    log("-" * 60)
    log(f"Total Group Coverage: {total_coverage:.1f}%")
    log(f"Total Rounds: {len(final_rounds)}")
    log("('Max vs 1' = The most times this player plays against/with any specific single person)")

    return best_schedule

def is_valid_table(players):
    # Teams: (0,1) vs (2,3)
    if players[0].name in players[1].teammates: return False
    if players[2].name in players[3].teammates: return False
    return True

def update_stats(p1, teammate, opponents):
    # Update P1
    p1.games_played += 1
    p1.teammates.add(teammate.name)
    p1.played_with[teammate.name] = p1.played_with.get(teammate.name, 0) + 1
    p1.interacted_with.add(teammate.name)
    for opp in opponents:
        p1.opponents.add(opp.name)
        p1.played_with[opp.name] = p1.played_with.get(opp.name, 0) + 1
        p1.interacted_with.add(opp.name)

if __name__ == "__main__":
    print("Enter number of participants OR a list of names separated by spaces:")
    user_in = input().strip()
    try:
        if user_in.isdigit():
            generate_canasta_bracket(int(user_in))
        else:
            generate_canasta_bracket(user_in)
    except Exception as e:
        print(f"An error occurred: {e}")
