import re, sys

def tokens(src):
    """Yield (kind, start, end) for string/template/comment tokens in JS source."""
    i=0; n=len(src)
    prev_sig=''  # last significant char for regex heuristic
    while i<n:
        c=src[i]
        if c=='/':
            # regex literal heuristic: previous non-space char
            k=i-1
            while k>=0 and src[k] in ' \t\n\r': k-=1
            pc=src[k] if k>=0 else ''
            if pc=='' or pc in '(,=:[!&|?{};+-*%<>~^':
                j=i+1; incls=False
                while j<n:
                    if src[j]=='\\': j+=2; continue
                    if src[j]=='[': incls=True
                    elif src[j]==']': incls=False
                    elif src[j]=='/' and not incls: j+=1; break
                    elif src[j]=='\n': break
                    j+=1
                yield ('regex',i,j); i=j; continue
        if c=='/' and i+1<n and src[i+1]=='/':
            j=src.find('\n',i)
            if j<0: j=n
            yield ('linecomment',i,j); i=j; continue
        if c=='/' and i+1<n and src[i+1]=='*':
            j=src.find('*/',i+2)
            j=n if j<0 else j+2
            yield ('blockcomment',i,j); i=j; continue
        if c=='"' or c=="'":
            q=c; j=i+1
            while j<n:
                if src[j]=='\\': j+=2; continue
                if src[j]==q: j+=1; break
                j+=1
            yield ('string',i,j); i=j; continue
        if c=='`':
            # template literal, may contain nested ${ } with strings/templates
            j=i+1; depth=0
            parts=[]
            while j<n:
                if src[j]=='\\': j+=2; continue
                if depth==0:
                    if src[j]=='`': j+=1; break
                    if src[j]=='$' and j+1<n and src[j+1]=='{':
                        depth=1; j+=2; continue
                    j+=1; continue
                else:
                    if src[j]=='{': depth+=1; j+=1; continue
                    if src[j]=='}':
                        depth-=1; j+=1; continue
                    if src[j] in '"\'':
                        q=src[j]; j+=1
                        while j<n:
                            if src[j]=='\\': j+=2; continue
                            if src[j]==q: j+=1; break
                            j+=1
                        continue
                    if src[j]=='`':
                        # nested template
                        d2=0; j+=1
                        while j<n:
                            if src[j]=='\\': j+=2; continue
                            if d2==0:
                                if src[j]=='`': j+=1; break
                                if src[j]=='$' and j+1<n and src[j+1]=='{': d2=1; j+=2; continue
                                j+=1
                            else:
                                if src[j]=='{': d2+=1
                                elif src[j]=='}': d2-=1
                                j+=1
                        continue
                    j+=1
            yield ('template',i,j); i=j; continue
        i+=1

if __name__=='__main__':
    src=open(sys.argv[1],encoding='utf-8').read()
    han=re.compile(r'[가-힣]')
    toks=list(tokens(src))
    kt=[t for t in toks if t[0] in ('string','template') and han.search(src[t[1]:t[2]])]
    print('all tokens',len(toks),'korean tokens',len(kt),'chars',sum(t[2]-t[1] for t in kt))
    for k,a,b in kt[:60]:
        print(k, a, src[:a].count('\n')+1, repr(src[a:b][:110]))
