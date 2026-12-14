// One ornament from the tree, drawn from the chain and linking to its page.
import { keepsakePicture } from "@blind-hat/client";
import { useRead, useServices } from "../app/context.tsx";
import { Link } from "../app/route.tsx";
import { Ornament } from "../ui/parts/Ornament.tsx";
import s from "./Hanging.module.css";

export function Hanging({ round, token, name, size = 76 }: { round: number; token: string; name: string; size?: number }) {
  const sv = useServices();
  const pic = useRead(`tree:${token}`, () => keepsakePicture(sv.rpc, sv.cfg.realm, token));
  return (
    <Link to={`/r/${round}/ornament`} className={s.link} aria-label={`${name}'s keepsake from hat ${round}`}>
      {pic.value ? <Ornament svg={pic.value.svg} alt="" size={size} /> : <span className={s.empty} style={{ width: size }} aria-hidden />}
    </Link>
  );
}
