from flask import Flask, render_template, request, Response
import tourn_gen
import io
import json

app = Flask(__name__)

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/generate', methods=['POST'])
def generate():
    data = request.json
    input_text = data.get('input', '')
    
    # Check if input is a number or a list of names
    if input_text.strip().isdigit():
        input_data = int(input_text.strip())
    else:
        input_data = input_text.replace('\n', ' ')
    
    def generate_stream():
        output_stream = io.StringIO()
        
        def progress_callback(current, total):
            # Yield progress as a JSON line
            yield json.dumps({'progress': current, 'total': total}) + '\n'
            
        best_schedule = tourn_gen.generate_canasta_bracket(input_data, output_stream, progress_callback)
        
        # Process best_schedule for JSON serialization
        if best_schedule:
            participants, rounds = best_schedule
            
            # Serialize rounds
            serialized_rounds = []
            for r in rounds:
                serialized_games = []
                for game in r['games']:
                    t1 = [p.name for p in game['t1']]
                    t2 = [p.name for p in game['t2']]
                    playing_byes = game.get('playing_byes', [])
                    serialized_games.append({'t1': t1, 't2': t2, 'playing_byes': playing_byes})
                
                serialized_rounds.append({
                    'games': serialized_games,
                    'sitting_out': r['sitting_out']
                })
            
            # Serialize stats
            serialized_stats = []
            total_unique_pairs = len(participants) * (len(participants) - 1) / 2
            
            for p_name in sorted(participants.keys()):
                p = participants[p_name]
                met_count = len(p.interacted_with)
                possible = len(participants) - 1
                pct = (met_count / possible) * 100 if possible > 0 else 0
                all_counts = [p.played_with.get(n, 0) for n in participants if n != p.name]
                max_inter = max(all_counts) if all_counts else 0
                
                serialized_stats.append({
                    'name': p_name,
                    'games_played': p.games_played,
                    'byes_count': p.byes_count,
                    'met_pct': int(pct),
                    'max_inter': max_inter
                })

            # Calculate total coverage
            all_interactions = set()
            for p in participants.values():
                for other in p.interacted_with:
                    all_interactions.add(tuple(sorted((p.name, other))))
            total_coverage = (len(all_interactions) / total_unique_pairs) * 100 if total_unique_pairs > 0 else 0

            result_data = {
                'rounds': serialized_rounds,
                'stats': serialized_stats,
                'total_coverage': total_coverage,
                'total_rounds': len(rounds)
            }
            
            yield json.dumps({'result': result_data}) + '\n'
        else:
            yield json.dumps({'error': 'Could not generate a valid schedule.'}) + '\n'

    return Response(generate_stream(), mimetype='application/x-ndjson')

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0')
