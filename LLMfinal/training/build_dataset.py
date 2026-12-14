"""Create an explicitly synthetic, family-disjoint pilot corpus; never user data.
The family, not its package-name variants, is the unit of splitting.
Run before train.py. Test families are fixed before training.
"""
import csv, hashlib, json, random, subprocess, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent
LABELS=['command_not_found','module_missing','syntax','permission','dependency','other']
# 0..5 train, 6..7 validation, 8..9 test. Each template family stays in one split.
FAMILIES={
'command_not_found':[
"bash: {pkg}: command not found", "'{pkg}' is not recognized as an internal or external command, operable program or batch file.",
"{pkg} : The term '{pkg}' is not recognized as the name of a cmdlet, function, script file, or operable program.",
"/bin/sh: 1: {pkg}: not found", "zsh: command not found: {pkg}",
"env: '{pkg}': No such file or directory", "The system cannot find the executable {pkg}. Check PATH.",
"Failed to spawn {pkg}: executable not found in PATH", "fish: Unknown command: {pkg}",
"Unable to locate interpreter executable {pkg}; command lookup failed."],
'module_missing':[
"ModuleNotFoundError: No module named '{pkg}'", "ImportError: No module named {pkg}",
"Traceback (most recent call last):\n  File 'main.py', line 2, in <module>\n    import {pkg}\nModuleNotFoundError: No module named '{pkg}'",
"Importing {pkg} failed. The module could not be found.", "The Python module {pkg} is missing from this interpreter.",
"python -m {pkg}\nNo module named {pkg}", "Python cannot find the installed module {pkg} in sys.path.",
"Import failed because the package {pkg} is absent in the active environment.", "Cannot locate module {pkg} while importing the application.",
"No Python package called {pkg} is available to import."],
'syntax':[
"SyntaxError: invalid syntax\n  File '{pkg}.py', line 4", "IndentationError: expected an indented block after 'if' statement",
"TabError: inconsistent use of tabs and spaces in indentation", "SyntaxError: '(' was never closed in {pkg}.py",
"SyntaxError: unterminated string literal (detected at line 3)", "SyntaxError: expected ':' after function definition in {pkg}.py",
"SyntaxError: Missing parentheses in call to 'print'", "IndentationError: unexpected indent in {pkg}.py",
"SyntaxError: unmatched ']' in {pkg}.py", "SyntaxError: cannot assign to literal here. Maybe you meant '==' instead of '='?"],
'permission':[
"PermissionError: [Errno 13] Permission denied: '{pkg}.csv'", "ERROR: Could not install packages due to an OSError: [Errno 13] Permission denied: '{pkg}'",
"OSError: [WinError 5] Access is denied: '{pkg}'", "bash: ./{pkg}: Permission denied",
"Unable to write {pkg}: insufficient privileges", "Access denied while opening {pkg}. Administrator permission required.",
"Operation not permitted: cannot modify {pkg}", "Cannot save {pkg}: read-only file system",
"PermissionError: [WinError 32] The process cannot access the file because it is being used by another process: '{pkg}'",
"Write access to {pkg} was refused by the operating system."],
'dependency':[
"ERROR: Cannot install {pkg}==1.0 and {pkg}==2.0 because these package versions have conflicting dependencies.",
"ERROR: ResolutionImpossible: dependency conflict for {pkg}", "ERROR: Could not find a version that satisfies the requirement {pkg}==99.0",
"ERROR: No matching distribution found for {pkg}", "ERROR: Package '{pkg}' requires a different Python: 3.8.0 not in '>=3.10'",
"{pkg} requires numpy<2, but you have numpy 2.0 which is incompatible.", "ERROR: Failed building wheel for {pkg}",
"ImportError: DLL load failed while importing {pkg}: The specified module could not be found.",
"ERROR: Ignored versions that require a different python version for {pkg}",
"ImportError: cannot import name 'feature' from '{pkg}' (version mismatch)"],
'other':[
"Python 3.11.9\nSuccessfully installed {pkg}\nIMPORT_OK", "ValueError: invalid literal for int() with base 10: '{pkg}'",
"TypeError: unsupported operand type(s) for +: 'int' and 'str'", "FileNotFoundError: [Errno 2] No such file or directory: '{pkg}.csv'",
"ConnectionError: network unreachable while downloading {pkg}", "KeyError: '{pkg}'",
"ZeroDivisionError: division by zero", "AttributeError: object has no attribute '{pkg}'",
"IndexError: list index out of range", "TimeoutError: request timed out for {pkg}"],
}
def main():
 ROOT.mkdir(exist_ok=True);rows=[]
 for label,templates in FAMILIES.items():
  for family,t in enumerate(templates):
   split='train' if family<6 else 'validation' if family<8 else 'test'
   # No mechanically varied copies across splits; separate package pools too.
   pools={'train':['pandas','numpy','flask','requests','pytest','scipy','matplotlib','jupyter'], 'validation':['fastapi','polars','seaborn','pillow','uvicorn','nltk','sympy','spacy'], 'test':['torch','sklearn','transformers','datasets','cv2','yaml','rich','streamlit']}
   for variant,pkg in enumerate(pools[split]):
    text=t.format(pkg=pkg)
    if variant%2:text='Running Python exercise\n'+text
    if variant%3==0:text+='\nProcess finished with exit code '+('0' if label=='other' and family==0 else '1')
    rows.append(dict(id=f'{label}-{family:02}-{variant:02}',text=text,label=label,group=f'{label}-{family:02}',split=split,source_type='authored_synthetic',source='training/build_dataset.py',human_reviewed=False))
 # Drop duplicate identical messages rather than inflating the sample count.
 seen=set();rows=[r for r in rows if not (r['text'] in seen or seen.add(r['text']))]
 # Separate challenge set: safely executed snippets, never added to training.
 cases=[('module_missing',"import instructiongap_nonexistent_module"),('module_missing',"__import__('missing_training_package')"),('syntax','if True print(1)'),('syntax','def broken(:\n pass'),('syntax','x = [1, 2'),('other',"int('hello')"),('other','1/0'),('other','[][4]'),('other',"open('instructiongap_file_does_not_exist.csv')"),('other',"{}['missing']"),('permission',"raise PermissionError(13, 'Permission denied', 'exercise.csv')")]
 for i,(label,code) in enumerate(cases):
  run=subprocess.run([sys.executable,'-I','-c',code],capture_output=True,text=True,timeout=5)
  rows.append(dict(id=f'challenge-{i:02}',text=run.stderr.strip(),label=label,group=f'challenge-{i:02}',split='challenge',source_type='controlled_execution' if label!='permission' else 'explicitly_raised_exception',source=code,human_reviewed=False))
 path=ROOT/'dataset.jsonl';path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows),encoding='utf8')
 with (ROOT/'dataset.csv').open('w',newline='',encoding='utf-8-sig') as f:
  w=csv.DictWriter(f,fieldnames=rows[0].keys());w.writeheader();w.writerows(rows)
 counts={s:sum(r['split']==s for r in rows) for s in ['train','validation','test','challenge']}
 manifest={'counts':counts,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'labels':LABELS,'split_unit':'template family; fixed before training','limitations':['Synthetic pilot, not student-collected data','Ground truth authored with AI assistance; no independent human label review','Test set has only two template families per class','Permission challenge is explicitly raised, not an actual OS denial','English logs only; no Korean prose benchmark','Other combines normal output and unsupported errors; it does not mean success']}
 (ROOT/'dataset_manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding='utf8');print(counts)
if __name__=='__main__':main()
